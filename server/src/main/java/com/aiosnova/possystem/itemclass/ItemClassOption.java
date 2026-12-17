package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record ItemClassOption(
        Long id,
        Long catalogId,
        Long classId,
        Long itemId,
        String remarkText,
        BigDecimal additionalPrice,
        int displayOrder,
        String status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt) {
}
