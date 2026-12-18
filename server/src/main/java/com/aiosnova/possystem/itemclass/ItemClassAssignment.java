package com.aiosnova.possystem.itemclass;

import java.time.LocalDateTime;
import com.fasterxml.jackson.annotation.JsonProperty;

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
    @JsonProperty("required")
    public boolean required() {
        return minSelection > 0;
    }
}
