package com.aiosnova.possystem.item;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;
import java.util.HashMap;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.stream.Collectors;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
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
    public Long centralCatalogId() {
        Long id = itemRepository.findCentralCatalog();
        return id != null && id > 0 ? id : null;
    }

    @Transactional(readOnly = true)
    public List<Category> findCentralCategories() {
        return categoryRepository.findAllShared();
    }

    private boolean isCentral(Long catalogId) {
        return catalogId.equals(centralCatalogId());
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
        Long central = centralCatalogId();
        var ownerNames = new HashMap<Long, String>();
        return rows.stream()
                .map(row -> ItemResponse.from(row.item(), catalogId,
                        pricesByItem.getOrDefault(row.item().id(), List.of()),
                        (catalogId.equals(row.item().catalogId()) ? assignmentsByItem.getOrDefault(row.item().id(), List.of())
                                : assignments.findByItemId(row.item().catalogId(), row.item().id())), row.hasImage(),
                        central == null ? ownerNames.computeIfAbsent(row.item().catalogId(), itemRepository::findOwnerName) : null,
                        central == null ? row.item().catalogId() : central))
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

        Long central = centralCatalogId();
        return ItemResponse.from(item, catalogId, priceRepository.findAllByItemId(catalogId, id),
                assignments.findByItemId(item.catalogId(), id), itemRepository.findImageKey(id) != null,
                central == null ? itemRepository.findOwnerName(item.catalogId()) : null,
                central == null ? item.catalogId() : central);
    }

    @Transactional
    public ItemResponse create(
            Long catalogId,
            CreateItemRequest request) {
        validateId(catalogId, "Catalog ID");
        requireActiveCatalog(catalogId);
        if (centralCatalogId() != null && !isCentral(catalogId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Create original items in the central item library.");
        }
        validateName(catalogId, request.name(), null);
        validateItemQuantity(request.itemQuantity());
        validateCategory(catalogId, request.categoryId(), null, isCentral(catalogId));
        validatePrices(request.prices());

        if (request.prices().stream().anyMatch(price -> price.id() != null)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "New item prices must not include existing price IDs.");
        }

        ProductMode mode = request.productMode() == null ? ProductMode.ITEM : request.productMode();
        checkListingConflict(catalogId, 0L, request.code(), request.name(), request.barcode());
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
            itemRepository.saveListing(catalogId, itemId, true);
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
            Long existingCategoryId, boolean central) {
        if (categoryId == null) {
            return;
        }

        validateId(categoryId, "Category ID");

        Category category = (central ? categoryRepository.findSharedById(categoryId) : categoryRepository.findById(catalogId, categoryId))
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
    public ItemResponse update(Long catalogId, Long id, UpdateItemRequest request) {
        if (centralCatalogId() != null) requireItemOwner(catalogId, id);
        updateMaster(catalogId, id, request, false, true);
        return findById(catalogId, id);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ItemResponse updateDetails(Long catalogId, Long id, UpdateItemRequest request) {
        requireItemOwner(catalogId, id);
        updateMaster(catalogId, id, request, true, true);
        return findById(catalogId, id);
    }

    @Transactional(readOnly = true)
    public void requireItemOwner(Long catalogId, Long id) {
        if (!catalogId.equals(findById(catalogId, id).ownerCatalogId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Edit original items in the central item library.");
        }
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ItemResponse updateCompanyStatus(Long catalogId, Long id, String status) {
        var item = findById(catalogId, id);
        var catalogs = new TreeSet<>(Set.of(catalogId));
        catalogs.add(item.ownerCatalogId());
        catalogs.forEach(this::requireActiveCatalog);
        item = findById(catalogId, id);
        if (item.status().equals(status)) return item;
        boolean owner = catalogId.equals(item.ownerCatalogId());
        if ("INACTIVE".equals(status) && itemRepository.isRequiredForLocalSale(id, catalogId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A sellable item in this company uses this option.");
        }
        if ("ACTIVE".equals(status) && itemRepository.hasUnavailableRequiredOptions(id, catalogId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Enable this item's option items in this company first.");
        }
        if (owner) {
            itemRepository.updateMasterStatus(catalogId, id, status);
            if ("ACTIVE".equals(status)) assignments.save(catalogId, id, item.productMode(), toRequests(
                    priceRepository.findAllByItemId(catalogId, id)), null);
        }
        itemRepository.setListingStatus(catalogId, id, status);
        return findById(catalogId, id);
    }

    private void updateMaster(Long managementCatalogId, Long id, UpdateItemRequest request, boolean preserveListing, boolean editCategory) {

        validateId(managementCatalogId, "Catalog ID");
        validateId(id, "Item ID");
        requireActiveCatalog(managementCatalogId);
        boolean central = isCentral(managementCatalogId);

        Item current = (preserveListing || central ? itemRepository.findMaster(id) : itemRepository.findById(managementCatalogId, id))
                .filter(item -> central || managementCatalogId.equals(item.catalogId()))
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Item not found."));

        Long catalogId = current.catalogId();
        validateName(catalogId, request.name(), id);
        validateItemQuantity(request.itemQuantity());
        validateItemQuantity(request.expectedItemQuantity());
        // All item writes hold the catalog lock. Reject stale counts, while allowing
        // a repeated absolute quantity to be saved without adding stock twice.
        if (request.itemQuantity().compareTo(current.itemQuantity()) != 0
                && request.expectedItemQuantity().compareTo(current.itemQuantity()) != 0) {
            throw new ItemQuantityConflictException();
        }
        List<ItemPrice> existingPrices = priceRepository.findAllByItemId(managementCatalogId, id);
        var prices = preserveListing ? toRequests(existingPrices) : request.prices();
        Long categoryId = editCategory ? request.categoryId() : current.categoryId();
        validateCategory(catalogId, categoryId, current.categoryId(), central);
        validatePrices(prices);
        if (!current.code().equals(request.code().trim()) || !current.name().equals(request.name().trim())
                || !Objects.equals(current.barcode(), optionalText(request.barcode()))) {
            for (var listing : itemRepository.findListings(id)) {
                if (listing.enabled()) {
                    checkListingConflict(listing.catalogId(), id, request.code(), request.name(), request.barcode());
                }
            }
        }

        ProductMode mode = request.productMode() == null ? current.productMode() : request.productMode();
        Item updated = new Item(
                id,
                catalogId,
                categoryId,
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
                preserveListing ? current.status() : request.status(),
                current.createdAt(),
                current.updatedAt());

        if (current.productMode() == ProductMode.ITEM && updated.productMode() != ProductMode.ITEM) {
            assignments.requireUnreferenced(catalogId, id);
        }
        try {
            int affected = itemRepository.update(updated);

            if (affected == 0
                    && itemRepository.findMaster(id).isEmpty()) {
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
                assignments.save(catalogId, id, updated.productMode(), prices, request.classAssignments());
                if (updated.productMode() == ProductMode.CHOOSER && itemRepository.findListings(id).stream()
                        .filter(row -> !row.catalogId().equals(managementCatalogId))
                        .flatMap(row -> priceRepository.findAllByItemId(row.catalogId(), id).stream())
                        .anyMatch(price -> price.sellingPrice().signum() != 0)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Set all company prices to zero before switching to a chooser.");
                }
            }
            if ("ACTIVE".equals(current.status()) && "INACTIVE".equals(updated.status())) {
                for (var listing : itemRepository.findListings(id)) {
                    if (itemRepository.isNeededByListedItem(id, listing.catalogId(), true)) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, "A shared item still uses this item as an option.");
                    }
                }
                assignments.afterItemDisabled(catalogId, id);
            }
            if (!preserveListing) {
                itemRepository.saveListing(managementCatalogId, id, true);
                if (itemRepository.isCompanyCatalog(catalogId)) itemRepository.setListingStatus(catalogId, id, updated.status());
                savePrices(managementCatalogId, id, request.prices(), existingPrices);
            }
            if (itemRepository.findListings(id).stream().anyMatch(row -> row.enabled()
                    && !row.catalogId().equals(managementCatalogId) && !row.catalogId().equals(catalogId) && itemRepository.hasMissingSharedOptions(id, row.catalogId()))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "An option item is missing in a company where this item is listed.");
            }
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

        boolean central = isCentral(catalogId);
        if (centralCatalogId() != null && !central) requireItemOwner(catalogId, id);
        if ((!central && !catalogId.equals(item.catalogId())) || !"INACTIVE".equals(item.status())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only inactive items can be deleted.");
        }

        if (itemRepository.hasActiveListing(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The item is still active in a company.");
        }
        assignments.requireUnreferenced(item.catalogId(), id);
        if (itemRepository.softDelete(item.catalogId(), id) != 1) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Item could not be deleted. Refresh and try again.");
        }
    }


    public record CompanyListing(Long catalogId, boolean enabled, long revision, List<ItemPriceRequest> prices) {}

    public record ListingChange(@NotNull @Positive Long catalogId,
            @NotNull Boolean enabled, @PositiveOrZero Long revision, List<@NotNull @Valid ItemPriceRequest> prices) {}

    @Transactional(readOnly = true)
    public List<CompanyListing> findCompanyListings(Long catalogId, Long id) {
        var item = findById(catalogId, id);
        boolean owner = catalogId.equals(item.ownerCatalogId());
        return itemRepository.findListings(id).stream()
                .filter(row -> owner || catalogId.equals(row.catalogId()))
                .map(row -> companyListing(id, catalogId, row)).toList();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void updateCompanyListings(Long catalogId, Long id, List<ListingChange> changes) {
        var visible = findById(catalogId, id);
        var affectedCatalogs = new TreeSet<Long>();
        affectedCatalogs.add(visible.ownerCatalogId());
        for (var change : changes) {
            if (!itemRepository.isCompanyCatalog(change.catalogId())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a company catalog.");
            }
            affectedCatalogs.add(change.catalogId());
        }
        affectedCatalogs.forEach(this::requireActiveCatalog);
        visible = findById(catalogId, id);

        Map<Long, ItemRepository.Listing> existing = new HashMap<>();
        itemRepository.findListings(id).forEach(row -> existing.put(row.catalogId(), row));
        Set<Long> changed = new HashSet<>();
        for (var change : changes) {
            Long target = change.catalogId();
            if (!changed.add(target)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A company can only be updated once.");
            }
            var before = existing.get(target);
            boolean local = catalogId.equals(target);
            boolean owner = catalogId.equals(visible.ownerCatalogId());
            if ((!local && !owner) || (!owner && (before == null || before.enabled() != change.enabled()))) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the source company can manage where this item is listed.");
            }
            if (!local && change.prices() != null && !change.prices().isEmpty()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Prices can only be edited in the current company.");
            }
            if (!Objects.equals(change.revision(), before == null ? null : before.revision())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Company settings changed. Close and reopen the editor.");
            }
            if (!change.enabled()) {
                if (target.equals(visible.ownerCatalogId())) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use the status switch to stop sales in the source company.");
                }
                if (before == null || !before.enabled()) continue;
                if (itemRepository.menuManaged(target, id)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Remove this listing in Menu Books or disable sales locally.");
                }
                if (itemRepository.isNeededByListedItem(id, target, false)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "A shared item in this company still uses this option.");
                }
                itemRepository.saveListing(target, id, false);
                continue;
            }
            var previousPrices = priceRepository.findAllByItemId(target, id);
            var prices = local ? change.prices() : !previousPrices.isEmpty() ? toRequests(previousPrices)
                    : visible.prices().stream().map(price -> new ItemPriceRequest(null, price.priceName(),
                            price.sellingPrice(), price.isDefault())).toList();
            validatePrices(prices);
            if (visible.productMode() == ProductMode.CHOOSER
                    && prices.stream().anyMatch(price -> price.sellingPrice().signum() != 0)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chooser prices must be zero.");
            }
            if (before == null || !before.enabled()) {
                checkListingConflict(target, id, visible.code(), visible.name(), visible.barcode());
            }
            if ((before == null || !before.enabled()) && !target.equals(visible.ownerCatalogId())
                    && itemRepository.hasMissingSharedOptions(id, target)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "List the assigned option items in this company first.");
            }
            itemRepository.saveListing(target, id, true);
            if (before == null) itemRepository.setListingStatus(target, id, visible.status());
            if (local || previousPrices.isEmpty()) savePrices(target, id, prices, previousPrices);
        }
        if (!isCentral(catalogId) && itemRepository.findListings(id).stream().noneMatch(ItemRepository.Listing::enabled)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Keep the item listed in at least one company.");
        }
    }

    private CompanyListing companyListing(Long id, Long catalogId, ItemRepository.Listing row) {
        return new CompanyListing(row.catalogId(), row.enabled(), row.revision(),
                catalogId.equals(row.catalogId()) ? toRequests(priceRepository.findAllByItemId(catalogId, id)) : List.of());
    }

    private List<ItemPriceRequest> toRequests(List<ItemPrice> prices) {
        return prices.stream().map(price -> new ItemPriceRequest(
                price.id(), price.priceName(), price.sellingPrice(), price.isDefault())).toList();
    }

    private void checkListingConflict(Long catalogId, Long id, String code, String name, String barcode) {
        if (itemRepository.hasListingConflict(catalogId, id, code.trim(), name.trim(), optionalText(barcode))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The company already has an item with this code, name or barcode.");
        }
    }

    private void savePrices(Long catalogId, Long id, List<ItemPriceRequest> prices, List<ItemPrice> existingPrices) {
        Set<Long> existingIds = new HashSet<>();
        Set<Long> retainedIds = new HashSet<>();

        for (ItemPrice price : existingPrices) {
            existingIds.add(price.id());
        }

        for (ItemPriceRequest price : prices) {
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

        for (ItemPriceRequest price : prices) {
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
