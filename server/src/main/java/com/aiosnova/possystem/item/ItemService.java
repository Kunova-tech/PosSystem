package com.aiosnova.possystem.item;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.dao.DataIntegrityViolationException;

import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.category.Category;

@Profile("database")
@Service
public class ItemService {

    private final ItemRepository itemRepository;
    private final ItemPriceRepository priceRepository;
    private final CategoryRepository categoryRepository;

    public ItemService(
            ItemRepository itemRepository,
            ItemPriceRepository priceRepository,
            CategoryRepository categoryRepository) {
        this.itemRepository = itemRepository;
        this.priceRepository = priceRepository;
        this.categoryRepository = categoryRepository;
    }

    @Transactional(readOnly = true)
    public List<ItemResponse> findAll(Long companyId) {
        validateId(companyId, "Company ID");

        return itemRepository.findAllByCompanyId(companyId)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public ItemResponse findById(Long companyId, Long id) {
        validateId(companyId, "Company ID");
        validateId(id, "Item ID");

        Item item = itemRepository.findById(companyId, id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Item not found."));

        return toResponse(item);
    }

    @Transactional
    public ItemResponse create(
            Long companyId,
            CreateItemRequest request) {
        validateId(companyId, "Company ID");
        requireActiveCompany(companyId);
        validateName(companyId, request.name(), null);
        validateItemQuantity(request.itemQuantity());
        validateCategory(companyId, request.categoryId(), null);
        validatePrices(request.prices());

        if (request.prices().stream().anyMatch(price -> price.id() != null)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "New item prices must not include existing price IDs.");
        }

        Item item = new Item(
                null,
                companyId,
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
                "ACTIVE",
                null,
                null);

        Long itemId = null;
        try {
            itemId = itemRepository.create(item);

            for (ItemPriceRequest price : request.prices()) {
                priceRepository.create(new ItemPrice(
                        null,
                        companyId,
                        itemId,
                        price.priceName().trim(),
                        price.sellingPrice(),
                        price.isDefault(),
                        null,
                        null));
            }
            return findById(companyId, itemId);
        } catch (DuplicateKeyException exception) {
            if (itemId == null && itemRepository.codeExists(companyId, request.code().trim())) {
                throw new ItemCodeConflictException();
            }
            if (itemId == null && itemRepository.nameExists(companyId, request.name().trim(), null)) {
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

    private ItemResponse toResponse(Item item) {
        return ItemResponse.from(item, priceRepository.findAllByItemId(item.companyId(), item.id()));
    }

    private void validateName(Long companyId, String name, Long excludedItemId) {
        if (name == null || name.isBlank() || name.length() > 150) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Item name is required and must be 150 characters or fewer.");
        }
        if (itemRepository.nameExists(companyId, name.trim(), excludedItemId)) {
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

    private void requireActiveCompany(Long companyId) {
        if (!itemRepository.lockCompany(companyId)) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Active company not found.");
        }
    }

    private void validateCategory(
            Long companyId,
            Long categoryId,
            Long existingCategoryId) {
        if (categoryId == null) {
            return;
        }

        validateId(categoryId, "Category ID");

        Category category = categoryRepository.findById(companyId, categoryId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Category does not exist in this company."));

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
        Long companyId,
        Long id,
        UpdateItemRequest request) {

    validateId(companyId, "Company ID");
    validateId(id, "Item ID");
    requireActiveCompany(companyId);

    Item current = itemRepository.findById(companyId, id)
            .orElseThrow(() -> new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Item not found."));

    validateName(companyId, request.name(), id);
    validateItemQuantity(request.itemQuantity());
    validateItemQuantity(request.expectedItemQuantity());
    // All item writes hold the company lock. Reject stale counts, while allowing
    // a repeated absolute quantity to be saved without adding stock twice.
    if (request.itemQuantity().compareTo(current.itemQuantity()) != 0
            && request.expectedItemQuantity().compareTo(current.itemQuantity()) != 0) {
        throw new ItemQuantityConflictException();
    }
    validateCategory(companyId, request.categoryId(), current.categoryId());
    validatePrices(request.prices());

    List<ItemPrice> existingPrices =
            priceRepository.findAllByItemId(companyId, id);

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

    Item updated = new Item(
            id,
            companyId,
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
            request.status(),
            current.createdAt(),
            current.updatedAt());

    try {
        int affected = itemRepository.update(updated);

        if (affected == 0
                && itemRepository.findById(companyId, id).isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Item not found.");
        }

        priceRepository.clearDefaults(companyId, id);

        for (ItemPrice existing : existingPrices) {
            if (!retainedIds.contains(existing.id())) {
                if (priceRepository.deleteById(
                        companyId, id, existing.id()) != 1) {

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
                    companyId,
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
                    companyId,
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

        return findById(companyId, id);
    } catch (DuplicateKeyException exception) {
        if (itemRepository.codeExistsExcludingItem(companyId, request.code().trim(), id)) {
            throw new ItemCodeConflictException();
        }
        if (itemRepository.nameExists(companyId, request.name().trim(), id)) {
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
    public void delete(Long companyId, Long id) {
        validateId(companyId, "Company ID");
        validateId(id, "Item ID");
        requireActiveCompany(companyId);

        Item item = itemRepository.findById(companyId, id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Item not found."));

        if (!"INACTIVE".equals(item.status())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only inactive items can be deleted.");
        }

        if (itemRepository.softDelete(companyId, id) != 1) {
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
}
