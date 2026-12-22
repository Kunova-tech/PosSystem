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
import org.springframework.web.bind.annotation.RestController;

@Profile("database")
@RestController
@RequestMapping("/api/groups/{groupId}/item-classes")
public class GroupItemClassController {
    private final ItemClassService service;
    private final PosCatalogService catalogs;

    public GroupItemClassController(ItemClassService service, PosCatalogService catalogs) {
        this.service = service;
        this.catalogs = catalogs;
    }

    @GetMapping
    public List<ItemClassSummary> findAll(@PathVariable Long groupId) {
        return service.findAll(catalogId(groupId));
    }

    @GetMapping("/selectable-items")
    public List<SelectableItem> findSelectableItems(@PathVariable Long groupId) {
        return service.findSelectableItems(catalogId(groupId));
    }

    @GetMapping("/{id}")
    public ItemClassResponse findById(@PathVariable Long groupId, @PathVariable Long id) {
        return service.findById(catalogId(groupId), id);
    }

    @PostMapping
    public ResponseEntity<ItemClassResponse> create(@PathVariable Long groupId,
            @Valid @RequestBody CreateItemClassRequest request) {
        var result = service.create(catalogId(groupId), request);
        var location = URI.create("/api/groups/" + groupId + "/item-classes/" + result.id());
        return ResponseEntity.created(location).body(result);
    }

    @PutMapping("/{id}")
    public ItemClassResponse update(@PathVariable Long groupId, @PathVariable Long id,
            @Valid @RequestBody UpdateItemClassRequest request) {
        return service.update(catalogId(groupId), id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long groupId, @PathVariable Long id) {
        service.delete(catalogId(groupId), id);
        return ResponseEntity.noContent().build();
    }

    private Long catalogId(Long groupId) {
        return catalogs.findForGroup(groupId).id();
    }
}
