package com.aiosnova.possystem.itemclass;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateItemClassRequest(
        @NotBlank @Size(max = 50) String code,
        @NotBlank @Size(max = 150) String name,
        @NotNull ItemClassType classType,
        @Size(max = 255) String description,
        @NotNull List<@NotNull @Valid ItemClassOptionRequest> options) {
}
