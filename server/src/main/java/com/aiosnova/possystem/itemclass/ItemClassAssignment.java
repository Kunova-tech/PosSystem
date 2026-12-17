package com.aiosnova.possystem.itemclass;

import java.time.LocalDateTime;

public record ItemClassAssignment(
        Long id,
        Long catalogId,
        Long itemId,
        Long classId,
        int minSelection,
        int maxSelection,
        int displayOrder,
        PricingMode pricingMode,
        LocalDateTime createdAt,
        LocalDateTime updatedAt) {
    public boolean required() {
        return minSelection > 0;
    }
}
