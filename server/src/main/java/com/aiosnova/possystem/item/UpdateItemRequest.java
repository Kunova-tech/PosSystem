package com.aiosnova.possystem.item;

import com.aiosnova.possystem.itemclass.ItemClassAssignmentRequest;

import java.util.List;
import java.math.BigDecimal;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record UpdateItemRequest(
        @NotBlank @Size(max = 50)
        String code,

        @NotBlank @Size(max = 150)
        String name,

        @NotBlank @Size(max = 150)
        String description,

        @Size(max = 255)
        String longDescription,

        @Size(max = 180)
        String shortDescription,

        @Size(max = 300)
        String kitchenDescription,

        @Size(max = 50)
        String barcode,

        @NotBlank @Size(max = 20)
        String uomCode,

        @NotNull @DecimalMin("0.000") @Digits(integer = 11, fraction = 3)
        BigDecimal itemQuantity,

        @NotNull @DecimalMin("0.000") @Digits(integer = 11, fraction = 3)
        BigDecimal expectedItemQuantity,

        @Size(max = 50)
        String kitchenQueue,

        @Positive
        Long categoryId,

        @NotNull
        Boolean weighingItem,

        @NotNull
        Boolean lotTracking,

        @NotNull
        Boolean openItem,
        Boolean allowNameOverride,

        @NotBlank
        @Pattern(regexp = "ACTIVE|INACTIVE")
        String status,

        @NotEmpty
        List<@NotNull @Valid ItemPriceRequest> prices,

        ProductMode productMode,

        List<@NotNull @Valid ItemClassAssignmentRequest> classAssignments) {
}
