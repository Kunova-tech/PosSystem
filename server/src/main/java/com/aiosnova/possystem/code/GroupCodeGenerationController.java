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
@RequestMapping("/api/groups/{groupId}")
public class GroupCodeGenerationController {

    private final CodeGenerationService service;
    private final PosCatalogService catalogService;

    public GroupCodeGenerationController(
            CodeGenerationService service,
            PosCatalogService catalogService) {
        this.service = service;
        this.catalogService = catalogService;
    }

    @PostMapping("/categories/generate-code")
    public GeneratedCodeResponse generateCategoryCode(
            @PathVariable("groupId") Long groupId) {
        Long catalogId = catalogService.findForGroup(groupId).id();
        return service.generateCategoryCode(catalogId);
    }

    @PostMapping("/items/generate-code")
    public GeneratedCodeResponse generateItemCode(
            @PathVariable("groupId") Long groupId,
            @Valid @RequestBody GenerateItemCodeRequest request) {
        Long catalogId = catalogService.findForGroup(groupId).id();
        return service.generateItemCode(catalogId, request.categoryId());
    }
}