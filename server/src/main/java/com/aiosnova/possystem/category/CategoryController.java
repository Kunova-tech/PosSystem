package com.aiosnova.possystem.category;

import org.springframework.context.annotation.Profile;

import java.net.URI;
import java.util.List;
import jakarta.validation.Valid;

import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.PutMapping;

import com.aiosnova.possystem.catalog.PosCatalogService;

@Profile("database")
@RestController
@RequestMapping("/api/companies/{companyId}/categories")
public class CategoryController {
    private final CategoryService service;
    private final PosCatalogService catalogService;
    private final CategoryReadService reads;

    public CategoryController(
            CategoryService service,
            PosCatalogService catalogService,
            CategoryReadService reads) {
        this.service = service;
        this.catalogService = catalogService;
        this.reads = reads;
    }

    @GetMapping
    public List<Category> findAll(@PathVariable("companyId") Long companyId) {
        return reads.findAllForCompany(companyId);
    }

    @GetMapping("/{id}")
    public Category findById(@PathVariable("companyId") Long companyId, @PathVariable("id") Long id) {
        return reads.findByIdForCompany(companyId, id);
    }

    @PostMapping
    public ResponseEntity<Category> create(@PathVariable("companyId") Long companyId,
            @Valid @RequestBody CreateCategoryRequest request) {
        Category category = service.create(
                catalogIdForCompany(companyId), request);

        URI location = URI.create(
                "/api/companies/" + companyId + "/categories/" + category.id());

        return ResponseEntity.created(location).body(category);
    }

    @PutMapping("/{id}")
    public Category update(@PathVariable("companyId") Long companyId, @PathVariable("id") Long id,
            @Valid @RequestBody UpdateCategoryRequest request) {
        return service.update(
                catalogIdForCompany(companyId), id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @PathVariable("companyId") Long companyId,
            @PathVariable("id") Long id) {
        service.delete(catalogIdForCompany(companyId), id);

        return ResponseEntity.noContent().build();
    }

    @PutMapping("/order")
    public List<Category> reorder(
            @PathVariable("companyId") Long companyId,
            @Valid @RequestBody ReorderCategoriesRequest request) {
        return service.reorder(catalogIdForCompany(companyId), request);
    }

    private Long catalogIdForCompany(Long companyId) {
        return catalogService.findForCompany(companyId).id();
    }

}
