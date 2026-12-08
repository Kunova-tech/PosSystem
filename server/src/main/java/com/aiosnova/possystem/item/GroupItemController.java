package com.aiosnova.possystem.item;

import java.net.URI;
import java.util.List;
import java.util.Map;

import com.aiosnova.possystem.catalog.PosCatalogService;
import jakarta.validation.Valid;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Profile("database")
@RestController
@RequestMapping("/api/groups/{groupId}/items")
public class GroupItemController {

    private final ItemService service;
    private final PosCatalogService catalogService;

    public GroupItemController(
            ItemService service,
            PosCatalogService catalogService) {
        this.service = service;
        this.catalogService = catalogService;
    }

    @ExceptionHandler({
            ItemCodeConflictException.class,
            ItemNameConflictException.class,
            ItemQuantityConflictException.class
    })
    public ResponseEntity<Map<String, String>> handleItemConflict(
            RuntimeException exception) {
        return ResponseEntity.status(409)
                .body(Map.of("message", exception.getMessage()));
    }

    @GetMapping
    public List<ItemResponse> findAll(
            @PathVariable("groupId") Long groupId) {
        return service.findAll(catalogIdForGroup(groupId));
    }

    @GetMapping("/{id}")
    public ItemResponse findById(
            @PathVariable("groupId") Long groupId,
            @PathVariable("id") Long id) {
        return service.findById(catalogIdForGroup(groupId), id);
    }

    @PostMapping
    public ResponseEntity<ItemResponse> create(
            @PathVariable("groupId") Long groupId,
            @Valid @RequestBody CreateItemRequest request) {
        ItemResponse item = service.create(
                catalogIdForGroup(groupId), request);

        URI location = URI.create(
                "/api/groups/" + groupId + "/items/" + item.id());

        return ResponseEntity.created(location).body(item);
    }

    @PutMapping("/{id}")
    public ItemResponse update(
            @PathVariable("groupId") Long groupId,
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateItemRequest request) {
        return service.update(catalogIdForGroup(groupId), id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @PathVariable("groupId") Long groupId,
            @PathVariable("id") Long id) {
        service.delete(catalogIdForGroup(groupId), id);

        return ResponseEntity.noContent().build();
    }

    private Long catalogIdForGroup(Long groupId) {
        return catalogService.findForGroup(groupId).id();
    }
}