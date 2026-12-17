package com.aiosnova.possystem.itemclass;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record UpdateItemClassRequest(
        @NotBlank @Size(max = 50) String code,
        @NotBlank @Size(max = 150) String name,
        @NotNull ItemClassType classType,
        @Size(max = 255) String description,
        @NotBlank @Pattern(regexp = "ACTIVE|INACTIVE") String status,
        @NotNull List<@NotNull @Valid ItemClassOptionRequest> options) {
}
