package com.aiosnova.possystem.item;

import java.time.LocalDateTime;
import java.math.BigDecimal;

public record Item (
    Long id,
    Long catalogId,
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
    ProductMode productMode,
    String status,
    LocalDateTime createdAt,
    LocalDateTime updatedAt
){}
