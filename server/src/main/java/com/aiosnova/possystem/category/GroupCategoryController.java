package com.aiosnova.possystem.category;

import java.net.URI;
import java.util.List;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.aiosnova.possystem.catalog.PosCatalogService;

import jakarta.validation.Valid;

@Profile("database")
@RestController
@RequestMapping("/api/groups/{groupId}/categories")
public class GroupCategoryController {
    
    private final CategoryService service;
    private final PosCatalogService catalogService;
    private final CategoryReadService reads;

    public GroupCategoryController(
        CategoryService service,
        PosCatalogService catalogService,
        CategoryReadService reads
    ){
        this.service = service;
        this.catalogService = catalogService;
        this.reads = reads;
    }

    @GetMapping
    public List<Category> findAll(
        @PathVariable("groupId") Long groupId
    ){
        return reads.findAllForGroup(groupId);
    }

    @GetMapping("/{id}")
    public Category findById(
        @PathVariable("groupId") Long groupId,
        @PathVariable("id") Long id
    ){
        return reads.findByIdForGroup(groupId, id);
    }

    @PostMapping
    public ResponseEntity<Category> create(
        @PathVariable("groupId") Long groupId,
        @Valid @RequestBody CreateCategoryRequest request
    ){
        Category category = service.create(
            catalogIdForGroup(groupId), request);

        URI location = URI.create(
            "/api/groups/" + groupId + "/categories/" + category.id()
        );

        return ResponseEntity.created(location).body(category);
    }

    @PutMapping("/{id}")
    public Category update(
        @PathVariable("groupId") Long groupId,
        @PathVariable("id") Long id,
        @Valid @RequestBody UpdateCategoryRequest request
    ){
        return service.update(catalogIdForGroup(groupId), id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
        @PathVariable("groupId") Long groupId,
        @PathVariable("id") Long id
    ){
        service.delete(catalogIdForGroup(groupId), id);

        return ResponseEntity.noContent().build();
    }

    @PutMapping("/order")
    public List<Category> reorder(
        @PathVariable("groupId") Long groupId,
        @Valid @RequestBody ReorderCategoriesRequest request
    ){
        return service.reorder(catalogIdForGroup(groupId), request);
    }

    private Long catalogIdForGroup(Long groupId){
        return catalogService.findForGroup(groupId).id();
    }
}
