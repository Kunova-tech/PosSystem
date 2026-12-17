package com.aiosnova.possystem.itemclass;

import java.time.LocalDateTime;

public record ItemClass(
        Long id,
        Long catalogId,
        String code,
        String name,
        ItemClassType classType,
        String description,
        String status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        LocalDateTime deletedAt) {
}
