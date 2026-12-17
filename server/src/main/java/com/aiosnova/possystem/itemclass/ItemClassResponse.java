package com.aiosnova.possystem.itemclass;

import java.time.LocalDateTime;
import java.util.List;

public record ItemClassResponse(
        Long id,
        Long catalogId,
        String code,
        String name,
        ItemClassType classType,
        String description,
        String status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        List<ItemClassOption> options) {
    public static ItemClassResponse from(ItemClass itemClass, List<ItemClassOption> options) {
        return new ItemClassResponse(itemClass.id(), itemClass.catalogId(), itemClass.code(),
                itemClass.name(), itemClass.classType(), itemClass.description(), itemClass.status(),
                itemClass.createdAt(), itemClass.updatedAt(), List.copyOf(options));
    }
}
