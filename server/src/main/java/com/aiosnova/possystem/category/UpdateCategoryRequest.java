package com.aiosnova.possystem.category;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record UpdateCategoryRequest (
    @NotBlank @Size(max = 50)
    String code,

    @NotBlank @Size(max = 150)
    String name,

    @Size(max = 10000)
    String description,

    @Size(max = 12)
    String itemPrefix,

    @Positive 
    Long parentId,

    @NotBlank @Pattern(regexp = "ACTIVE|INACTIVE")
    String status
){
}
