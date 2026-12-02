package com.aiosnova.possystem.item;

import java.time.LocalDateTime;
import java.util.List;

public record ItemResponse(
        Long id,
        Long companyId,
        Long categoryId,
        String code,
        String description,
        String longDescription,
        String shortDescription,
        String kitchenDescription,
        String barcode,
        String uomCode,
        String kitchenQueue,
        boolean weighingItem,
        boolean lotTracking,
        boolean openItem,
        String status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        List<ItemPrice> prices) {
    public static ItemResponse from(
            Item item,
            List<ItemPrice> prices) {
        return new ItemResponse(item.id(), item.companyId(), item.categoryId(), item.code(), item.description(),
                item.longDescription(), item.shortDescription(), item.kitchenDescription(), item.barcode(),
                item.uomCode(), item.kitchenQueue(), item.weighingItem(), item.lotTracking(), item.openItem(),
                item.status(), item.createdAt(), item.updatedAt(), List.copyOf(prices));
    }
}
