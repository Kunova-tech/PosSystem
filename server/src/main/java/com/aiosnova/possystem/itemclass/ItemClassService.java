package com.aiosnova.possystem.itemclass;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import com.aiosnova.possystem.item.ItemRepository;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@Service
public class ItemClassService {
    private final ItemClassRepository classes;
    private final ItemClassOptionRepository options;
    private final ItemRepository items;
    private final ItemClassAssignmentService assignments;

    public ItemClassService(ItemClassRepository classes, ItemClassOptionRepository options,
            ItemRepository items, ItemClassAssignmentService assignments) {
        this.classes = classes;
        this.options = options;
        this.items = items;
        this.assignments = assignments;
    }

    @Transactional(readOnly = true)
    public List<SelectableItem> findSelectableItems(Long catalogId) {
        return options.findSelectableItems(catalogId);
    }

    @Transactional(readOnly = true)
    public List<ItemClassSummary> findAll(Long catalogId) {
        return classes.findAllByCatalogId(catalogId);
    }

    @Transactional(readOnly = true)
    public ItemClassResponse findById(Long catalogId, Long id) {
        return ItemClassResponse.from(requireClass(catalogId, id), options.findByClassId(catalogId, id));
    }

    @Transactional(readOnly = true)
    public List<ItemClassResponse> findByIds(Long catalogId, List<Long> ids) {
        if (ids.isEmpty() || ids.size() > 100 || ids.stream().anyMatch(id -> id == null || id <= 0)
                || new HashSet<>(ids).size() != ids.size()) {
            throw invalid("Provide 1 to 100 distinct positive class IDs.");
        }
        Map<Long, ItemClass> byId = new HashMap<>();
        Map<Long, List<ItemClassOption>> grouped = new HashMap<>();
        for (var row : classes.findPreviewRows(catalogId, ids)) {
            Long id = row.itemClass().id();
            byId.putIfAbsent(id, row.itemClass());
            if (row.option() != null) {
                grouped.computeIfAbsent(id, key -> new ArrayList<>()).add(row.option());
            }
        }
        // Never render a partial preview when a class is missing or belongs to another catalog.
        if (!byId.keySet().containsAll(ids)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Item class not found.");
        }
        return ids.stream().map(id -> ItemClassResponse.from(byId.get(id), grouped.getOrDefault(id, List.of())))
                .toList();
    }

    @Transactional
    public ItemClassResponse create(Long catalogId, CreateItemClassRequest request) {
        lockCatalog(catalogId);
        validateOptions(catalogId, request.classType(), request.options(), Map.of(), false);
        var value = new ItemClass(null, catalogId, request.code().strip(), request.name().strip(),
                request.classType(), description(request.description()), "ACTIVE", null, null, null);
        try {
            Long id = classes.create(value);
            for (var option : request.options()) {
                options.create(catalogId, id, option);
            }
            return findById(catalogId, id);
        } catch (DuplicateKeyException exception) {
            throw conflict("The class code or an option already exists.");
        }
    }

    @Transactional
    public ItemClassResponse update(Long catalogId, Long id, UpdateItemClassRequest request) {
        lockCatalog(catalogId);
        ItemClass current = requireClass(catalogId, id);
        Map<Long, ItemClassOption> existing = new HashMap<>();
        for (var option : options.findByClassId(catalogId, id)) {
            existing.put(option.id(), option);
        }
        if (current.classType() != request.classType()
                && (!existing.isEmpty() || classes.hasAssignments(catalogId, id))) {
            throw conflict("Remove options and assignments before changing the class type.");
        }
        boolean reactivating = "INACTIVE".equals(current.status()) && "ACTIVE".equals(request.status());
        Set<Long> retained = validateOptions(catalogId, request.classType(), request.options(), existing, reactivating);
        var value = new ItemClass(id, catalogId, request.code().strip(), request.name().strip(),
                request.classType(), description(request.description()), request.status(),
                current.createdAt(), current.updatedAt(), null);
        try {
            classes.update(value);
            for (var old : existing.values()) {
                if (!retained.contains(old.id())) {
                    options.delete(catalogId, id, old.id());
                }
            }
            // Release unique keys before swapping two option sources, preserving both option IDs.
            for (var option : request.options()) {
                if (option.id() != null && sourceChanged(existing.get(option.id()), option)) {
                    options.update(catalogId, id, new ItemClassOptionRequest(option.id(), null,
                            "__edit_" + UUID.randomUUID(), option.additionalPrice(),
                            option.displayOrder(), option.status()));
                }
            }
            for (var option : request.options()) {
                if (option.id() == null) {
                    options.create(catalogId, id, option);
                } else {
                    options.update(catalogId, id, option);
                }
            }
            boolean addedItem = request.classType() == ItemClassType.ITEM && request.options().stream()
                    .anyMatch(row -> row.id() == null || sourceChanged(existing.get(row.id()), row));
            assignments.afterClassUpdate(catalogId, id, addedItem);
            return findById(catalogId, id);
        } catch (DuplicateKeyException exception) {
            throw conflict("The class code or an option already exists.");
        }
    }

    @Transactional
    public void delete(Long catalogId, Long id) {
        lockCatalog(catalogId);
        if (!"INACTIVE".equals(requireClass(catalogId, id).status())) {
            throw conflict("Only inactive classes can be deleted.");
        }
        if (classes.hasAssignments(catalogId, id)) {
            throw conflict("Remove item assignments before deleting this class.");
        }
        if (classes.softDelete(catalogId, id) != 1) {
            throw conflict("The class changed. Refresh and try again.");
        }
    }

    private Set<Long> validateOptions(Long catalogId, ItemClassType type,
            List<ItemClassOptionRequest> requested, Map<Long, ItemClassOption> existing, boolean reactivating) {
        Set<Long> retained = new HashSet<>();
        Set<Long> itemIds = new HashSet<>();
        Set<Long> itemsToCheck = new HashSet<>();
        Set<String> remarks = new HashSet<>();
        for (var option : requested) {
            Long id = option.id();
            if (id != null && (!existing.containsKey(id) || !retained.add(id))) {
                throw invalid("Option IDs must belong to this class and occur only once.");
            }
            if (!option.isSourceValid() || (type == ItemClassType.ITEM) != (option.itemId() != null)) {
                throw invalid("Each option must match the class type.");
            }
            if (type == ItemClassType.ITEM) {
                if (!itemIds.add(option.itemId())) {
                    throw invalid("An item can appear only once per class.");
                }
                // Allow disabling a class or retaining a link after its product became inactive.
                var old = id == null ? null : existing.get(id);
                if (old == null || sourceChanged(old, option)
                        || ((reactivating || "INACTIVE".equals(old.status())) && "ACTIVE".equals(option.status()))) {
                    itemsToCheck.add(option.itemId());
                }
            } else if (!remarks.add(option.remarkText().toLowerCase(Locale.ROOT))) {
                throw invalid("A remark can appear only once per class.");
            }
        }
        if (!itemsToCheck.isEmpty() && options.countSelectableItems(catalogId, itemsToCheck) != itemsToCheck.size()) {
            throw invalid("Choose active, non-deleted ITEM products from this catalog.");
        }
        return retained;
    }

    private boolean sourceChanged(ItemClassOption old, ItemClassOptionRequest option) {
        return !Objects.equals(old.itemId(), option.itemId())
                || !Objects.equals(old.remarkText(), option.remarkText());
    }

    private void lockCatalog(Long catalogId) {
        if (!items.lockActiveCatalog(catalogId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Active catalog not found.");
        }
    }

    private ItemClass requireClass(Long catalogId, Long id) {
        if (id == null || id <= 0) {
            throw invalid("Class ID must be positive.");
        }
        return classes.findById(catalogId, id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Item class not found."));
    }

    private String description(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }
}
