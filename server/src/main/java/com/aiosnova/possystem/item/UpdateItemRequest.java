package com.aiosnova.possystem.item;

import java.util.List;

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
        String description,

        @Size(max = 10000)
        String longDescription,

        @Size(max = 180)
        String shortDescription,

        @Size(max = 300)
        String kitchenDescription,

        @Size(max = 50)
        String barcode,

        @NotBlank @Size(max = 20)
        String uomCode,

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

        @NotBlank
        @Pattern(regexp = "ACTIVE|INACTIVE")
        String status,

        @NotEmpty
        List<@NotNull @Valid ItemPriceRequest> prices) {
}