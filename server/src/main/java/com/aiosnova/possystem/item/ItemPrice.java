package com.aiosnova.possystem.item;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record ItemPrice (
    Long id,
    Long catalogId,
    Long itemId,
    String priceName,
    BigDecimal sellingPrice,
    boolean isDefault,
    LocalDateTime createdAt,
    LocalDateTime updatedAt
){}
