package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@Profile("database")
@RestController
public class ItemCategoryReadController {
    private final PosCatalogService catalogs;
    private final CategoryService categories;

    public ItemCategoryReadController(PosCatalogService catalogs, CategoryService categories) {
        this.catalogs = catalogs;
        this.categories = categories;
    }

    @GetMapping("/api/{ownerType:companies|groups}/{ownerId}/categories/item-categories")
    @Transactional(readOnly = true)
    public List<Category> find(@PathVariable String ownerType, @PathVariable Long ownerId) {
        var catalog = "companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId);
        return categories.findItemCategories(catalog.id());
    }
}
