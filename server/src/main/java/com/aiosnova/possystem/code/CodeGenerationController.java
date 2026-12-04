package com.aiosnova.possystem.code;

import jakarta.validation.Valid;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Profile("database")
@RestController
@RequestMapping("/api/companies/{companyId}")
public class CodeGenerationController {
    private final CodeGenerationService service;

    public CodeGenerationController(CodeGenerationService service) {
        this.service = service;
    }

    @PostMapping("/categories/generate-code")
    public GeneratedCodeResponse generateCategoryCode(@PathVariable("companyId") Long companyId) {
        return service.generateCategoryCode(companyId);
    }

    @PostMapping("/items/generate-code")
    public GeneratedCodeResponse generateItemCode(@PathVariable("companyId") Long companyId,
            @Valid @RequestBody GenerateItemCodeRequest request) {
        return service.generateItemCode(companyId, request.categoryId());
    }
}
