package com.aiosnova.possystem.item;

import com.aiosnova.possystem.itemclass.ItemClassAssignment;

import java.time.LocalDateTime;
import java.math.BigDecimal;
import java.util.List;

public record ItemResponse(
        Long id,
        Long catalogId,
        Long ownerCatalogId,
        Long assignmentCatalogId,
        String ownerName,
        Long categoryId,
        String code,
        String name,
        String description,
        String longDescription,
        String shortDescription,
        String kitchenDescription,
        String barcode,
        String uomCode,
        BigDecimal itemQuantity,
        String kitchenQueue,
        boolean weighingItem,
        boolean lotTracking,
        boolean openItem,
        boolean allowNameOverride,
        String status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        List<ItemPrice> prices,
        ProductMode productMode,
        boolean hasImage,
        List<ItemClassAssignment> classAssignments) {
    public static ItemResponse from(
            Item item,
            List<ItemPrice> prices,
            List<ItemClassAssignment> assignments) {
        return from(item, prices, assignments, false);
    }

    public static ItemResponse from(Item item, List<ItemPrice> prices,
            List<ItemClassAssignment> assignments, boolean hasImage) {
        return from(item, item.catalogId(), prices, assignments, hasImage);
    }

    public static ItemResponse from(Item item, Long catalogId, List<ItemPrice> prices,
            List<ItemClassAssignment> assignments, boolean hasImage) {
        return from(item, catalogId, prices, assignments, hasImage, null);
    }

    public static ItemResponse from(Item item, Long catalogId, List<ItemPrice> prices,
            List<ItemClassAssignment> assignments, boolean hasImage, String ownerName) {
        return from(item, catalogId, prices, assignments, hasImage, ownerName, item.catalogId());
    }

    public static ItemResponse from(Item item, Long catalogId, List<ItemPrice> prices,
            List<ItemClassAssignment> assignments, boolean hasImage, String ownerName, Long ownerCatalogId) {
        // Older catalogs could set this unused flag on a chooser.
        boolean openItem = item.openItem() && item.productMode() != ProductMode.CHOOSER;
        return new ItemResponse(item.id(), catalogId, ownerCatalogId, item.catalogId(), ownerName, item.categoryId(), item.code(), item.name(), item.description(),
                item.longDescription(), item.shortDescription(), item.kitchenDescription(), item.barcode(),
                item.uomCode(), item.itemQuantity(), item.kitchenQueue(), item.weighingItem(), item.lotTracking(), openItem, openItem && item.allowNameOverride(),
                item.status(), item.createdAt(), item.updatedAt(), List.copyOf(prices),
                item.productMode(), hasImage, List.copyOf(assignments));
    }
}
