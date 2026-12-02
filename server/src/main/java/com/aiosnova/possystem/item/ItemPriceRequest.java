package com.aiosnova.possystem.item;

import java.math.BigDecimal;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record ItemPriceRequest(
        @Positive
        Long id,
        
        @NotBlank @Size(max = 50)
        String priceName,

        @NotNull
        @DecimalMin("0.00")
        @Digits(integer = 10, fraction = 2)
        BigDecimal sellingPrice,

        @NotNull
        Boolean isDefault) {
}