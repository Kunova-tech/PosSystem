package com.aiosnova.possystem.itemclass;

import java.net.URI;
import java.util.List;

import com.aiosnova.possystem.catalog.PosCatalogService;
import jakarta.validation.Valid;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Profile("database")
@RestController
@RequestMapping("/api/companies/{companyId}/item-classes")
public class ItemClassController {
    private final ItemClassService service;
    private final PosCatalogService catalogs;
    private final ItemClassReadService reads;

    public ItemClassController(ItemClassService service, PosCatalogService catalogs, ItemClassReadService reads) {
        this.service = service;
        this.catalogs = catalogs;
        this.reads = reads;
    }

    @GetMapping
    public List<ItemClassSummary> findAll(@PathVariable Long companyId) {
        return reads.findAllForCompany(companyId);
    }

    @GetMapping("/selectable-items")
    public List<SelectableItem> findSelectableItems(@PathVariable Long companyId) {
        return reads.findSelectableItemsForCompany(companyId);
    }

    @GetMapping("/batch")
    public List<ItemClassResponse> findByIds(@PathVariable Long companyId, @RequestParam List<Long> ids) {
        return reads.findByIdsForCompany(companyId, ids);
    }

    @GetMapping("/{id}")
    public ItemClassResponse findById(@PathVariable Long companyId, @PathVariable Long id) {
        return reads.findByIdForCompany(companyId, id);
    }

    @PostMapping
    public ResponseEntity<ItemClassResponse> create(@PathVariable Long companyId,
            @Valid @RequestBody CreateItemClassRequest request) {
        var result = service.create(catalogId(companyId), request);
        var location = URI.create("/api/companies/" + companyId + "/item-classes/" + result.id());
        return ResponseEntity.created(location).body(result);
    }

    @PutMapping("/{id}")
    public ItemClassResponse update(@PathVariable Long companyId, @PathVariable Long id,
            @Valid @RequestBody UpdateItemClassRequest request) {
        return service.update(catalogId(companyId), id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long companyId, @PathVariable Long id) {
        service.delete(catalogId(companyId), id);
        return ResponseEntity.noContent().build();
    }

    private Long catalogId(Long companyId) {
        return catalogs.findForCompany(companyId).id();
    }
}
