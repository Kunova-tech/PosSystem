package com.aiosnova.possystem.code;

import com.aiosnova.possystem.catalog.PosCatalogService;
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
    private final PosCatalogService catalogService;

    public CodeGenerationController(
            CodeGenerationService service,
            PosCatalogService catalogService) {
        this.service = service;
        this.catalogService = catalogService;
    }

    @PostMapping("/categories/generate-code")
    public GeneratedCodeResponse generateCategoryCode(
            @PathVariable("companyId") Long companyId) {
        Long catalogId = catalogService.findForCompany(companyId).id();
        return service.generateCategoryCode(catalogId);
    }

    @PostMapping("/items/generate-code")
    public GeneratedCodeResponse generateItemCode(
            @PathVariable("companyId") Long companyId,
            @Valid @RequestBody GenerateItemCodeRequest request) {
        Long catalogId = catalogService.findForCompany(companyId).id();
        return service.generateItemCode(catalogId, request.categoryId());
    }
}