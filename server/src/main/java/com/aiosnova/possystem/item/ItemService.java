package com.aiosnova.possystem.item;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.dao.DataIntegrityViolationException;

import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.itemclass.ItemClassAssignment;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentService;

@Profile("database")
@Service
public class ItemService {

    private final ItemRepository itemRepository;
    private final ItemPriceRepository priceRepository;
    private final CategoryRepository categoryRepository;
    private final ItemClassAssignmentService assignments;

    public ItemService(
            ItemRepository itemRepository,
            ItemPriceRepository priceRepository,
            CategoryRepository categoryRepository,
            ItemClassAssignmentService assignments) {
        this.itemRepository = itemRepository;
        this.priceRepository = priceRepository;
        this.categoryRepository = categoryRepository;
        this.assignments = assignments;
    }

    @Transactional(readOnly = true)
    public List<ItemResponse> findAll(Long catalogId) {
        validateId(catalogId, "Catalog ID");

        var rows = itemRepository.findAllByCatalogId(catalogId);
        if (rows.isEmpty()) return List.of();

        // Keep the two one-to-many collections separate to avoid multiplying prices by assignments.
        var assignmentsByItem = assignments.byItem(catalogId);
        var pricesByItem = priceRepository.findAllByCatalogId(catalogId).stream()
                .collect(Collectors.groupingBy(ItemPrice::itemId));
        return rows.stream()
                .map(row -> ItemResponse.from(row.item(),
                        pricesByItem.getOrDefault(row.item().id(), List.of()),
                        assignmentsByItem.getOrDefault(row.item().id(), List.of()), row.hasImage()))
                .toList();
    }

    @Transactional(readOnly = true)
    public ItemResponse findById(Long catalogId, Long id) {
        validateId(catalogId, "Catalog ID");
        validateId(id, "Item ID");

        Item item = itemRepository.findById(catalogId, id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Item not found."));

        return toResponse(item, assignments.findByItemId(catalogId, id));
    }

    @Transactional
    public ItemResponse create(
            Long catalogId,
            CreateItemRequest request) {
        validateId(catalogId, "Catalog ID");
        requireActiveCatalog(catalogId);
        validateName(catalogId, request.name(), null);
        validateItemQuantity(request.itemQuantity());
        validateCategory(catalogId, request.categoryId(), null);
        validatePrices(request.prices());

        if (request.prices().stream().anyMatch(price -> price.id() != null)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "New item prices must not include existing price IDs.");
        }

        ProductMode mode = request.productMode() == null ? ProductMode.ITEM : request.productMode();
        Item item = new Item(
                null,
                catalogId,
                request.categoryId(),
                request.code().trim(),
                request.name().trim(),
                request.description().trim(),
                optionalText(request.longDescription()),
                optionalText(request.shortDescription()),
                optionalText(request.kitchenDescription()),
                optionalText(request.barcode()),
                request.uomCode().trim(),
                request.itemQuantity(),
                optionalText(request.kitchenQueue()),
                request.weighingItem(),
                request.lotTracking(),
                request.openItem(),
                nameOverride(mode, request.openItem(), request.allowNameOverride(), false),
                mode,
                "ACTIVE",
                null,
                null);

        Long itemId = null;
        try {
            itemId = itemRepository.create(item);
            if (request.classAssignments() != null || item.productMode() == ProductMode.CHOOSER) {
                assignments.save(catalogId, itemId, item.productMode(), request.prices(), request.classAssignments());
            }

            for (ItemPriceRequest price : request.prices()) {
                priceRepository.create(new ItemPrice(
                        null,
                        catalogId,
                        itemId,
                        price.priceName().trim(),
                        price.sellingPrice(),
                        price.isDefault(),
                        null,
                        null));
            }
            return findById(catalogId, itemId);
        } catch (DuplicateKeyException exception) {
            if (itemId == null && itemRepository.codeExists(catalogId, request.code().trim())) {
                throw new ItemCodeConflictException();
            }
            if (itemId == null && itemRepository.nameExists(catalogId, request.name().trim(), null)) {
                throw new ItemNameConflictException();
            }
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "The item code or price name already exists.");
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Item could not be saved. Check its category and prices.");
        }
    }

    private ItemResponse toResponse(Item item, List<ItemClassAssignment> rows) {
        return ItemResponse.from(item, priceRepository.findAllByItemId(item.catalogId(), item.id()), rows,
                itemRepository.findImageKey(item.id()) != null);
    }

    private void validateName(Long catalogId, String name, Long excludedItemId) {
        if (name == null || name.isBlank() || name.length() > 150) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Item name is required and must be 150 characters or fewer.");
        }
        if (itemRepository.nameExists(catalogId, name.trim(), excludedItemId)) {
            throw new ItemNameConflictException();
        }
    }

    private void validateItemQuantity(BigDecimal quantity) {
        if (quantity == null || quantity.signum() < 0 || quantity.scale() > 3
                || quantity.compareTo(new BigDecimal("99999999999.999")) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Item quantity must be from 0 to 99999999999.999, with at most three decimal places.");
        }
    }

    private void requireActiveCatalog(Long catalogId) {
        if (!itemRepository.lockActiveCatalog(catalogId)) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Active catalog not found.");
        }
    }

    private void validateCategory(
            Long catalogId,
            Long categoryId,
            Long existingCategoryId) {
        if (categoryId == null) {
            return;
        }

        validateId(categoryId, "Category ID");

        Category category = categoryRepository.findById(catalogId, categoryId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Category does not exist in this catalog."));

        // Retain historical assignments during ordinary edits and status changes,
        // but do not allow an inactive category to receive a new item assignment.
        if (!"ACTIVE".equals(category.status()) && !categoryId.equals(existingCategoryId)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Select an active category for this item.");
        }
    }

    private void validatePrices(List<ItemPriceRequest> prices) {
        if (prices == null || prices.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "At least one selling price is required.");
        }

        Set<String> names = new HashSet<>();
        int defaultCount = 0;

        for (ItemPriceRequest price : prices) {
            if (price == null
                    || price.priceName() == null
                    || price.priceName().isBlank()
                    || price.priceName().length() > 50) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Each price needs a name of 50 characters or fewer.");
            }

            String normalizedName = price.priceName()
                    .trim()
                    .toLowerCase(Locale.ROOT);

            if (!names.add(normalizedName)) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Price names must be unique with an item");
            }

            BigDecimal amount = price.sellingPrice();

            if (amount == null
                    || amount.signum() < 0
                    || amount.scale() > 2
                    || amount.compareTo(new BigDecimal("9999999999.99")) > 0) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Selling prices must be non-negative, within range, "
                                + "and have at most two decimal places.");
            }

            if (price.isDefault() == null) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Each price must specify whether it is the default");
            }

            if (Boolean.TRUE.equals(price.isDefault())) {
                defaultCount++;
            }
        }

        if (defaultCount != 1) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Exactly one default price is required");
        }
    }

    @Transactional
public ItemResponse update(
        Long catalogId,
        Long id,
        UpdateItemRequest request) {

    validateId(catalogId, "Catalog ID");
    validateId(id, "Item ID");
    requireActiveCatalog(catalogId);

    Item current = itemRepository.findById(catalogId, id)
            .orElseThrow(() -> new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Item not found."));

    validateName(catalogId, request.name(), id);
    validateItemQuantity(request.itemQuantity());
    validateItemQuantity(request.expectedItemQuantity());
    // All item writes hold the catalog lock. Reject stale counts, while allowing
    // a repeated absolute quantity to be saved without adding stock twice.
    if (request.itemQuantity().compareTo(current.itemQuantity()) != 0
            && request.expectedItemQuantity().compareTo(current.itemQuantity()) != 0) {
        throw new ItemQuantityConflictException();
    }
    validateCategory(catalogId, request.categoryId(), current.categoryId());
    validatePrices(request.prices());

    List<ItemPrice> existingPrices =
            priceRepository.findAllByItemId(catalogId, id);

    Set<Long> existingIds = new HashSet<>();
    Set<Long> retainedIds = new HashSet<>();

    for (ItemPrice price : existingPrices) {
        existingIds.add(price.id());
    }

    for (ItemPriceRequest price : request.prices()) {
        if (price.id() == null) {
            continue;
        }

        validateId(price.id(), "Price ID");

        if (!existingIds.contains(price.id())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "A price does not belong to this item.");
        }

        if (!retainedIds.add(price.id())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "The same price ID cannot appear more than once.");
        }
    }

    ProductMode mode = request.productMode() == null ? current.productMode() : request.productMode();
    Item updated = new Item(
            id,
            catalogId,
            request.categoryId(),
            request.code().trim(),
            request.name().trim(),
            request.description().trim(),
            optionalText(request.longDescription()),
            optionalText(request.shortDescription()),
            optionalText(request.kitchenDescription()),
            optionalText(request.barcode()),
            request.uomCode().trim(),
            request.itemQuantity(),
            optionalText(request.kitchenQueue()),
            request.weighingItem(),
            request.lotTracking(),
            request.openItem(),
            nameOverride(mode, request.openItem(), request.allowNameOverride(), current.allowNameOverride()),
            mode,
            request.status(),
            current.createdAt(),
            current.updatedAt());

    if (current.productMode() == ProductMode.ITEM && updated.productMode() != ProductMode.ITEM) {
        assignments.requireUnreferenced(catalogId, id);
    }
    try {
        int affected = itemRepository.update(updated);

        if (affected == 0
                && itemRepository.findById(catalogId, id).isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Item not found.");
        }

        // Legacy edits may omit both fields. Recheck availability before putting a product back on sale.
        boolean reactivating = "INACTIVE".equals(current.status()) && "ACTIVE".equals(updated.status());
        if (updated.openItem() && (!current.openItem() || reactivating)) {
            assignments.afterOpenItemEnabled(catalogId, id);
        }
        if (request.classAssignments() != null || current.productMode() != updated.productMode()
                || reactivating || updated.productMode() == ProductMode.CHOOSER) {
            assignments.save(catalogId, id, updated.productMode(), request.prices(), request.classAssignments());
        }
        if ("ACTIVE".equals(current.status()) && "INACTIVE".equals(updated.status())) {
            assignments.afterItemDisabled(catalogId, id);
        }
        priceRepository.clearDefaults(catalogId, id);

        for (ItemPrice existing : existingPrices) {
            if (!retainedIds.contains(existing.id())) {
                if (priceRepository.deleteById(
                        catalogId, id, existing.id()) != 1) {

                    throw new ResponseStatusException(
                            HttpStatus.CONFLICT,
                            "The price list changed. Reload the item.");
                }

                continue;
            }

            // Temporary names allow existing prices to swap names
            // without violating the unique price-name constraint.
            ItemPrice temporary = new ItemPrice(
                    existing.id(),
                    catalogId,
                    id,
                    "__edit_" + UUID.randomUUID(),
                    existing.sellingPrice(),
                    false,
                    existing.createdAt(),
                    existing.updatedAt());

            if (priceRepository.update(temporary) != 1) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "The price list changed. Reload the item.");
            }
        }

        for (ItemPriceRequest price : request.prices()) {
            ItemPrice savedPrice = new ItemPrice(
                    price.id(),
                    catalogId,
                    id,
                    price.priceName().trim(),
                    price.sellingPrice(),
                    price.isDefault(),
                    null,
                    null);

            if (price.id() == null) {
                priceRepository.create(savedPrice);
            } else if (priceRepository.update(savedPrice) != 1) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "The price list changed. Reload the item.");
            }
        }

        return findById(catalogId, id);
    } catch (DuplicateKeyException exception) {
        if (itemRepository.codeExistsExcludingItem(catalogId, request.code().trim(), id)) {
            throw new ItemCodeConflictException();
        }
        if (itemRepository.nameExists(catalogId, request.name().trim(), id)) {
            throw new ItemNameConflictException();
        }
        throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "The item code or price name already exists.");
    } catch (DataIntegrityViolationException exception) {
        throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Item could not be updated. Check its category "
                        + "and whether removed prices are referenced.");
    }
}

    @Transactional
    public void delete(Long catalogId, Long id) {
        validateId(catalogId, "Catalog ID");
        validateId(id, "Item ID");
        requireActiveCatalog(catalogId);

        Item item = itemRepository.findById(catalogId, id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Item not found."));

        if (!"INACTIVE".equals(item.status())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only inactive items can be deleted.");
        }

        assignments.requireUnreferenced(catalogId, id);
        if (itemRepository.softDelete(catalogId, id) != 1) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Item could not be deleted. Refresh and try again.");
        }
    }

    private void validateId(Long id, String fieldName) {
        if (id == null || id <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    fieldName + " must be a positive number.");
        }
    }

    private String optionalText(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }

        return value.trim();
    }

    private boolean nameOverride(ProductMode mode, boolean openItem, Boolean requested, boolean previous) {
        if (openItem && mode == ProductMode.CHOOSER) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chooser prices come from the selected item.");
        }
        if (!openItem && Boolean.TRUE.equals(requested)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only open items can allow name changes.");
        }
        return openItem && (requested == null ? previous : requested);
    }
}
