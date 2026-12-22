package com.aiosnova.possystem.item;

import java.net.URI;
import java.util.List;
import java.util.Map;

import com.aiosnova.possystem.catalog.PosCatalogService;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;

@Profile("database")
@RestController
@RequestMapping("/api/companies/{companyId}/items")
public class ItemController {

    private final ItemService service;
    private final PosCatalogService catalogService;
    private final ItemListService itemListService;

    public ItemController(
            ItemService service,
            PosCatalogService catalogService,
            ItemListService itemListService) {
        this.service = service;
        this.catalogService = catalogService;
        this.itemListService = itemListService;
    }

    @ExceptionHandler({ ItemCodeConflictException.class, ItemNameConflictException.class,
            ItemQuantityConflictException.class })
    public ResponseEntity<Map<String, String>> handleItemConflict(RuntimeException exception) {
        return ResponseEntity.status(409).body(Map.of("message", exception.getMessage()));
    }

    @GetMapping
    public List<ItemResponse> findAll(@PathVariable("companyId") Long companyId) {
        return itemListService.findAllForCompany(companyId);
    }

    @GetMapping("/{id}")
    public ItemResponse findById(@PathVariable("companyId") Long companyId, @PathVariable("id") Long id) {
        return service.findById(catalogIdForCompany(companyId), id);
    }

    @PostMapping
    public ResponseEntity<ItemResponse> create(@PathVariable("companyId") Long companyId,
            @Valid @RequestBody CreateItemRequest request) {

        ItemResponse item = service.create(
                catalogIdForCompany(companyId), request);

        URI location = URI.create(
                "/api/companies/" + companyId
                        + "/items/" + item.id());

        return ResponseEntity.created(location).body(item);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @PathVariable("companyId") Long companyId,
            @PathVariable("id") Long id) {

        service.delete(catalogIdForCompany(companyId), id);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{id}")
    public ItemResponse update(@PathVariable("companyId") Long companyId, @PathVariable("id") Long id,
            @Valid @RequestBody UpdateItemRequest request) {
        return service.update(
                catalogIdForCompany(companyId), id, request);
    }

    private Long catalogIdForCompany(Long companyId) {
        return catalogService.findForCompany(companyId).id();
    }
}
