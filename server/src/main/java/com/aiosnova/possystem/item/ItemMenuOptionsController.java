package com.aiosnova.possystem.item;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.itemclass.ItemClassResponse;
import com.aiosnova.possystem.itemclass.ItemClassService;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@RestController
public class ItemMenuOptionsController {
    private final PosCatalogService catalogs;
    private final ItemService items;
    private final ItemClassService classes;

    public ItemMenuOptionsController(PosCatalogService catalogs, ItemService items, ItemClassService classes) {
        this.catalogs = catalogs;
        this.items = items;
        this.classes = classes;
    }

    @GetMapping("/api/{type:companies|groups}/{ownerId}/items/{itemId}/item-classes/{classId}")
    @Transactional(readOnly = true)
    public ItemClassResponse find(@PathVariable String type, @PathVariable Long ownerId, @PathVariable Long itemId, @PathVariable Long classId) {
        var item = items.findById(("companies".equals(type) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id(), itemId);
        if (item.classAssignments().stream().noneMatch(row -> row.classId().equals(classId))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Item class not found.");
        }
        return classes.findById(item.assignmentCatalogId(), classId);
    }
}
