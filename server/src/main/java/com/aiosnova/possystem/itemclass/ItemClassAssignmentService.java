package com.aiosnova.possystem.itemclass;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.aiosnova.possystem.item.ItemPriceRequest;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Availability;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Link;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@Service
public class ItemClassAssignmentService {
    private final ItemClassAssignmentRepository repository;

    public ItemClassAssignmentService(ItemClassAssignmentRepository repository) {
        this.repository = repository;
    }

    public List<ItemClassAssignment> findByItemId(Long catalogId, Long itemId) {
        return repository.findByItemId(catalogId, itemId);
    }

    public Map<Long, List<ItemClassAssignment>> byItem(Long catalogId) {
        return repository.findByCatalogId(catalogId).stream()
                .collect(Collectors.groupingBy(ItemClassAssignment::itemId));
    }

    // Called after the item write, inside the caller's transaction and catalog lock.
    @Transactional(propagation = Propagation.MANDATORY)
    public void save(Long catalogId, Long itemId, ProductMode mode, List<ItemPriceRequest> prices,
            List<ItemClassAssignmentRequest> requested) {
        if (mode == ProductMode.CHOOSER && prices.stream().anyMatch(p -> p.sellingPrice().signum() != 0)) {
            throw invalid("All chooser parent prices must be zero.");
        }
        Map<Long, ItemClassAssignment> existing = repository.findByItemId(catalogId, itemId).stream()
                .collect(Collectors.toMap(ItemClassAssignment::classId, Function.identity()));
        // Older clients omit assignments on status and stock updates. Only [] explicitly clears them.
        List<ItemClassAssignmentRequest> rows = requested == null
                ? existing.values().stream().map(this::toRequest).toList() : requested;
        Set<Long> ids = new HashSet<>();
        for (var row : rows) {
            if (!ids.add(row.classId())) {
                throw invalid("Each class can be assigned only once.");
            }
        }
        var classes = availability(catalogId, ids);
        int chooserGroups = 0;
        for (var row : rows) {
            Availability group = classes.get(row.classId());
            if (group == null || (!existing.containsKey(row.classId()) && !"ACTIVE".equals(group.status()))) {
                throw invalid("Select active classes from this catalog.");
            }
            if (row.minSelection() < 0 || row.maxSelection() < 1 || !row.isSelectionRangeValid()
                    || row.displayOrder() < 0 || !row.isItemPriceSelectionValid()) {
                throw invalid("Invalid assignment selection range or order.");
            }
            if (row.pricingMode() == PricingMode.ITEM_PRICE) {
                if (group.classType() != ItemClassType.ITEM) {
                    throw invalid("ITEM_PRICE requires an ITEM class.");
                }
                if (group.openItems() > 0) throw new OpenItemPricingConflictException();
                chooserGroups++;
            }
            // Max is a ceiling. A temporary shortage matters only if it prevents the minimum.
            if (row.minSelection() > group.available()) {
                throw conflict("Class " + row.classId() + " has too few available options.");
            }
        }
        if (chooserGroups != (mode == ProductMode.CHOOSER ? 1 : 0)) {
            throw invalid("Only a chooser can have an ITEM_PRICE class and it must have exactly one.");
        }
        if (requested == null) {
            return;
        }
        for (Long id : existing.keySet()) {
            if (!ids.contains(id)) {
                repository.delete(catalogId, itemId, id);
            }
        }
        boolean addedLink = false;
        for (var row : rows) {
            var previous = existing.get(row.classId());
            if (previous == null) {
                repository.create(catalogId, itemId, row);
                addedLink |= classes.get(row.classId()).classType() == ItemClassType.ITEM;
            } else if (!row.equals(toRequest(previous))) {
                repository.update(catalogId, itemId, row);
            }
        }
        if (addedLink) {
            checkCycle(repository.links(catalogId), new Node(itemId, false));
        }
    }

    private ItemClassAssignmentRequest toRequest(ItemClassAssignment row) {
        return new ItemClassAssignmentRequest(row.classId(), row.minSelection(), row.maxSelection(),
                row.displayOrder(), row.pricingMode());
    }

    private Map<Long, Availability> availability(Long catalogId, Set<Long> ids) {
        return ids.isEmpty() ? Map.of() : repository.availability(catalogId, ids).stream()
                .collect(Collectors.toMap(Availability::classId, Function.identity()));
    }

    public void requireUnreferenced(Long catalogId, Long itemId) {
        if (!repository.referencingClasses(catalogId, itemId).isEmpty()) {
            throw conflict("Remove this item from class options before deleting it or changing its product mode.");
        }
    }

    public void afterOpenItemEnabled(Long catalogId, Long itemId) {
        if (repository.hasOpenChooserOption(catalogId, null, itemId)) {
            throw new OpenItemPricingConflictException();
        }
    }

    public void afterItemDisabled(Long catalogId, Long itemId) {
        checkRequirements(catalogId, Set.copyOf(repository.referencingClasses(catalogId, itemId)));
    }

    public void afterClassUpdate(Long catalogId, Long classId, boolean checkLinks) {
        if (checkLinks && repository.hasOpenChooserOption(catalogId, classId, null)) {
            throw new OpenItemPricingConflictException();
        }
        checkRequirements(catalogId, Set.of(classId));
        if (checkLinks) {
            checkCycle(repository.links(catalogId), new Node(classId, true));
        }
    }

    private void checkRequirements(Long catalogId, Set<Long> ids) {
        if (ids.isEmpty()) return;
        var requirements = repository.requirements(catalogId, ids);
        if (requirements.isEmpty()) return;
        var classes = availability(catalogId, ids);
        for (var rule : requirements) {
            Availability group = classes.get(rule.classId());
            if (group == null || group.available() < rule.minSelection()) {
                throw conflict("Item " + rule.code() + " requires " + rule.minSelection()
                        + " available options in class " + rule.classId() + ".");
            }
        }
    }

    private record Node(Long id, boolean isClass) {}

    // Every new cycle must pass through the source of a changed link. Include inactive links
    // so re-enabling a class or item cannot silently create a cycle.
    private void checkCycle(List<Link> links, Node start) {
        Map<Node, List<Node>> graph = new HashMap<>();
        for (var link : links) {
            Node item = new Node(link.itemId(), false);
            Node group = new Node(link.classId(), true);
            graph.computeIfAbsent(link.option() ? group : item, key -> new ArrayList<>())
                    .add(link.option() ? item : group);
        }
        Set<Node> visited = new HashSet<>();
        var queue = new ArrayDeque<Node>();
        queue.add(start);
        while (!queue.isEmpty()) {
            Node node = queue.remove();
            for (Node next : graph.getOrDefault(node, List.of())) {
                if (next.equals(start)) {
                    throw conflict("This change would create a circular item reference.");
                }
                if (visited.add(next)) queue.add(next);
            }
        }
    }

    private ResponseStatusException invalid(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
