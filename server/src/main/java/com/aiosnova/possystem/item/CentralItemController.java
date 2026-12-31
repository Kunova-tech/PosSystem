package com.aiosnova.possystem.item;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryService;
import com.aiosnova.possystem.category.CreateCategoryRequest;
import com.aiosnova.possystem.category.UpdateCategoryRequest;
import com.aiosnova.possystem.category.ReorderCategoriesRequest;
import com.aiosnova.possystem.code.CodeGenerationService;
import com.aiosnova.possystem.code.GeneratedCodeResponse;
import com.aiosnova.possystem.itemclass.ItemClassResponse;
import com.aiosnova.possystem.itemclass.ItemClassService;
import com.aiosnova.possystem.itemclass.ItemClassSummary;
import com.aiosnova.possystem.itemclass.CreateItemClassRequest;
import com.aiosnova.possystem.itemclass.UpdateItemClassRequest;
import com.aiosnova.possystem.itemclass.SelectableItem;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@RestController
@RequestMapping("/api/item-library/1")
public class CentralItemController {
    private final ItemService items;
    private final ItemClassService classes;
    private final CodeGenerationService codes;

    private final CategoryService categories;

    public CentralItemController(ItemService items, ItemClassService classes, CodeGenerationService codes, CategoryService categories) {
        this.categories = categories;
        this.items = items;
        this.classes = classes;
        this.codes = codes;
    }

    @GetMapping("/pos-catalog")
    public Map<String, Long> catalog() {
        return Map.of("id", items.centralCatalogId());
    }

    @GetMapping({"/categories", "/categories/item-categories"})
    public List<Category> categories() {
        return items.findCentralCategories();
    }

    @PostMapping("/categories")
    public ResponseEntity<Category> createCategory(@Valid @RequestBody CreateCategoryRequest request) {
        var saved = categories.create(items.centralCatalogId(), request);
        return ResponseEntity.created(URI.create("/api/item-library/1/categories/" + saved.id())).body(saved);
    }

    @PostMapping("/categories/generate-code")
    public GeneratedCodeResponse generateCategoryCode() {
        return codes.generateCategoryCode(items.centralCatalogId());
    }

    @PutMapping("/categories/order")
    public List<Category> reorderCategories(@Valid @RequestBody ReorderCategoriesRequest request) {
        return categories.reorder(items.centralCatalogId(), request);
    }

    @PutMapping("/categories/{id}")
    public Category updateCategory(@PathVariable Long id, @Valid @RequestBody UpdateCategoryRequest request) {
        return categories.update(items.centralCatalogId(), id, request);
    }

    @DeleteMapping("/categories/{id}")
    public ResponseEntity<Void> deleteCategory(@PathVariable Long id) {
        categories.delete(items.centralCatalogId(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/items")
    public List<ItemResponse> list() {
        return items.findAll(items.centralCatalogId());
    }

    @GetMapping("/items/{id}")
    public ItemResponse detail(@PathVariable Long id) {
        return items.findById(items.centralCatalogId(), id);
    }

    @PostMapping("/items")
    public ResponseEntity<ItemResponse> create(@Valid @RequestBody CreateItemRequest request) {
        var item = items.create(items.centralCatalogId(), request);
        return ResponseEntity.created(URI.create("/api/item-library/1/items/" + item.id())).body(item);
    }

    @PostMapping("/items/generate-code")
    public GeneratedCodeResponse generate(@RequestBody Map<String, Long> request) {
        return codes.generateCentralItemCode(items.centralCatalogId(), request.get("categoryId"));
    }

    @PutMapping("/items/{id}")
    public ItemResponse update(@PathVariable Long id, @Valid @RequestBody UpdateItemRequest request) {
        return items.update(items.centralCatalogId(), id, request);
    }

    @DeleteMapping("/items/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        items.delete(items.centralCatalogId(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/items/{id}/companies")
    public List<ItemService.CompanyListing> listings(@PathVariable Long id) {
        return items.findCompanyListings(items.centralCatalogId(), id);
    }

    @PutMapping("/items/{id}/companies")
    public ResponseEntity<?> updateListings(@PathVariable Long id,
            @Valid @RequestBody ItemController.CompanyListingsRequest request) {
        try {
            items.updateCompanyListings(items.centralCatalogId(), id, request.changes());
            return ResponseEntity.noContent().build();
        } catch (ResponseStatusException exception) {
            return ResponseEntity.status(exception.getStatusCode()).body(Map.of("message",
                    exception.getReason() == null ? "Could not save company settings." : exception.getReason()));
        }
    }

    @GetMapping("/item-classes")
    public List<ItemClassSummary> classes() {
        return classes.findAll(items.centralCatalogId());
    }

    @GetMapping("/item-classes/selectable-items")
    public List<SelectableItem> selectableItems() {
        return classes.findSelectableItems(items.centralCatalogId());
    }

    @GetMapping("/item-classes/{id}")
    public ItemClassResponse centralClass(@PathVariable Long id) {
        return classes.findById(items.centralCatalogId(), id);
    }

    @GetMapping("/item-classes/batch")
    public List<ItemClassResponse> centralClasses(@RequestParam List<Long> ids) {
        return classes.findByIds(items.centralCatalogId(), ids);
    }

    @PostMapping("/item-classes")
    public ResponseEntity<ItemClassResponse> createClass(@Valid @RequestBody CreateItemClassRequest request) {
        var row = classes.create(items.centralCatalogId(), request);
        return ResponseEntity.created(URI.create("/api/item-library/1/item-classes/" + row.id())).body(row);
    }

    @PutMapping("/item-classes/{id}")
    public ItemClassResponse updateClass(@PathVariable Long id, @Valid @RequestBody UpdateItemClassRequest request) {
        return classes.update(items.centralCatalogId(), id, request);
    }

    @DeleteMapping("/item-classes/{id}")
    public ResponseEntity<Void> deleteClass(@PathVariable Long id) {
        classes.delete(items.centralCatalogId(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/items/{id}/item-classes")
    public List<ItemClassSummary> itemClasses(@PathVariable Long id) {
        return classes.findAll(detail(id).assignmentCatalogId());
    }

    @GetMapping("/items/{id}/item-classes/{classId}")
    public ItemClassResponse itemClass(@PathVariable Long id, @PathVariable Long classId) {
        return classes.findById(detail(id).assignmentCatalogId(), classId);
    }

    @GetMapping("/items/{id}/item-classes/batch")
    public List<ItemClassResponse> itemClasses(@PathVariable Long id, @RequestParam List<Long> ids) {
        return classes.findByIds(detail(id).assignmentCatalogId(), ids);
    }

    @ExceptionHandler({ItemCodeConflictException.class, ItemNameConflictException.class, ItemQuantityConflictException.class})
    public ResponseEntity<Map<String, String>> conflict(RuntimeException exception) {
        return ResponseEntity.status(409).body(Map.of("message", exception.getMessage()));
    }
}
