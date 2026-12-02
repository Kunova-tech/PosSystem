package com.aiosnova.possystem.item;

import java.time.LocalDateTime;

public record Item (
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
    LocalDateTime updatedAt
){}
