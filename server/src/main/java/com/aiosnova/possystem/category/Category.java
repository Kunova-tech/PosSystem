package com.aiosnova.possystem.category;

import java.time.LocalDateTime;

public record Category(
        Long id,
        Long catalogId,
        Long parentId,
        String code,
        String name,
        String description,
        String itemPrefix,
        int displayOrder,
        String status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}