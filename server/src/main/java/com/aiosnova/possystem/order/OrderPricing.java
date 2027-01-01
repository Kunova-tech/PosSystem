package com.aiosnova.possystem.order;

import com.aiosnova.possystem.item.ItemResponse;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.itemclass.ItemClassService;
import com.aiosnova.possystem.itemclass.OpenItemPricingConflictException;
import com.aiosnova.possystem.itemclass.PricingMode;
import static com.aiosnova.possystem.order.OrderModels.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class OrderPricing {
    private final ItemService items;
    private final ItemClassService classes;
    public OrderPricing(ItemService items, ItemClassService classes) { this.items = items; this.classes = classes; }

    public PricedUnit price(Long catalogId, UnitRequest request) {
        var item = items.findById(catalogId, request.itemId());
        if (!"ACTIVE".equals(item.status())) throw invalid("This item is inactive.");
        String name = item.name();
        var override = request.openItemPrice();
        boolean openItem = item.openItem() && item.productMode() != ProductMode.CHOOSER;
        if (!openItem && (override != null || request.openItemName() != null)) {
            throw invalid("This item does not allow overrides.");
        }
        if (openItem && (override == null || override.signum() <= 0 || override.scale() > 2
                || override.precision() - override.scale() > 10)) {
            throw invalid("Enter a valid open item price.");
        }
        if (request.openItemName() != null) {
            name = request.openItemName().strip();
            if (!item.allowNameOverride() || name.isBlank() || name.length() > 150
                    || name.codePoints().anyMatch(Character::isISOControl)) {
                throw invalid("Invalid open item name.");
            }
        }
        var selected = new HashMap<Long, Selection>();
        for (var row : request.selections()) {
            if (selected.put(row.classId(), row) != null) throw invalid("Duplicate option group.");
        }
        if (selected.keySet().stream().anyMatch(id -> item.classAssignments().stream().noneMatch(a -> a.classId().equals(id))))
            throw invalid("An option group is not assigned to this item.");
        BigDecimal base = override != null ? override : defaultPrice(item), extra = BigDecimal.ZERO;
        var snapshots = new ArrayList<OptionSnapshot>();
        for (var assignment : item.classAssignments().stream().sorted(Comparator.comparingInt(a -> a.displayOrder())).toList()) {
            var group = classes.findById(assignment.catalogId(), assignment.classId());
            if (!"ACTIVE".equals(group.status())) throw invalid("An option group is inactive.");
            var choice = selected.get(group.id());
            var ids = choice == null ? List.<Long>of() : choice.optionIds();
            if (new HashSet<>(ids).size() != ids.size() || ids.size() < assignment.minSelection() || ids.size() > assignment.maxSelection())
                throw invalid("Invalid number of selected options.");
            for (Long id : ids.stream().sorted().toList()) {
                var option = group.options().stream().filter(o -> o.id().equals(id) && "ACTIVE".equals(o.status()))
                        .findFirst().orElseThrow(() -> invalid("An option is unavailable."));
                ItemResponse subitem = option.itemId() == null ? null : items.findById(catalogId, option.itemId());
                if (subitem != null && !"ACTIVE".equals(subitem.status())) throw invalid("An option item is inactive.");
                BigDecimal amount = BigDecimal.ZERO;
                if (assignment.pricingMode() == PricingMode.ITEM_PRICE) {
                    if (subitem == null) throw invalid("Selected item price requires an item.");
                    if (subitem.openItem()) throw new OpenItemPricingConflictException();
                    base = defaultPrice(subitem);
                    amount = base;
                } else if (assignment.pricingMode() == PricingMode.ADDITIONAL_PRICE) {
                    amount = option.additionalPrice(); extra = extra.add(amount);
                }
                snapshots.add(new OptionSnapshot(group.id(), id, option.itemId(), group.name(),
                        subitem == null ? option.remarkText() : subitem.name(), assignment.pricingMode().name(), amount));
            }
        }
        BigDecimal total = base.add(extra).setScale(2);
        if (total.compareTo(request.expectedPrice()) != 0) throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Item prices have changed. Refresh the menu and review this order.");
        return new PricedUnit(item.id(), item.code(), name, total, List.copyOf(snapshots));
    }
    private BigDecimal defaultPrice(ItemResponse item) {
        return item.prices().stream().filter(p -> p.isDefault()).findFirst().orElseThrow(() -> invalid("Default price missing.")).sellingPrice();
    }
    private ResponseStatusException invalid(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
}
