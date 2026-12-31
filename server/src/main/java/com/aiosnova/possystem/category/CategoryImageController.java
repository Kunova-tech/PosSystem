package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.item.ItemService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups|item-library}/{ownerId}/{resource:categories|items}/{id}/image")
class CategoryImageController {
    private final ItemService items;
    private final ItemRepository itemRepository;
    private final CategoryService categories;
    private final PosCatalogService catalogs;
    private final CategoryImageStorage images;

    CategoryImageController(CategoryService categories, ItemService items, PosCatalogService catalogs, CategoryImageStorage images, ItemRepository itemRepository) {
        this.items = items;
        this.itemRepository = itemRepository;
        this.categories = categories;
        this.catalogs = catalogs;
        this.images = images;
    }

    @PutMapping(consumes = {MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE})
    ResponseEntity<Void> save(@PathVariable String ownerType, @PathVariable Long ownerId,
                              @PathVariable String resource, @PathVariable Long id, HttpServletRequest request) throws IOException {
        String code = requireImageOwner(ownerType, ownerId, resource, id);
        String currentKey = storedKey(resource, id);
        String key = currentKey;
        if (code != null) {
            key = "possystem/items/" + id;
        }
        byte[] bytes = request.getInputStream().readNBytes(CategoryImageStorage.MAX_BYTES + 1);
        images.save(key, bytes);
        if (!key.equals(currentKey)) {
            itemRepository.setImageKey(id, key);
        }
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping
    ResponseEntity<Void> delete(@PathVariable String ownerType, @PathVariable Long ownerId,
                                @PathVariable String resource, @PathVariable Long id) {
        requireImageOwner(ownerType, ownerId, resource, id);
        String key = storedKey(resource, id);
        if (!key.equals(legacyKey(resource, id))) {
            images.delete(legacyKey(resource, id));
        }
        images.delete(key);
        if ("items".equals(resource)) itemRepository.setImageKey(id, null);
        return ResponseEntity.noContent().build();
    }

    @GetMapping
    ResponseEntity<byte[]> read(@PathVariable String ownerType, @PathVariable Long ownerId,
                                @PathVariable String resource, @PathVariable Long id, HttpServletRequest request) {
        if ("categories".equals(resource)) {
            var catalog = "companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId);
            if (categories.findItemCategories(catalog.id()).stream().noneMatch(category -> category.id().equals(id))) {
                categories.findById(catalog.id(), id);
            }
        } else {
            resolveCode(ownerType, ownerId, resource, id);
        }
        String validator = request.getHeader("If-None-Match");
        // Private browser cache: validate before reuse so edits and deletes appear immediately.
        CacheControl cache = CacheControl.noCache().cachePrivate();
        CategoryImageStorage.SavedImage image;
        try {
            String key = storedKey(resource, id);
            image = validator == null ? images.read(key) : images.read(key, validator);
        } catch (org.springframework.web.server.ResponseStatusException exception) {
            if (exception.getStatusCode().value() != 404) throw exception;
            return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
        }
        if (image == null) {
            return ResponseEntity.status(304).cacheControl(cache).eTag(validator).build();
        }
        return ResponseEntity.ok()
                .cacheControl(cache)
                .eTag(image.etag())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(image.contentType()))
                .body(image.bytes());
    }

    private String requireImageOwner(String ownerType, Long ownerId, String resource, Long id) {
        if ("items".equals(resource) && !"item-library".equals(ownerType)) {
            items.requireItemOwner(resolveCatalogId(ownerType, ownerId), id);
        }
        return resolveCode(ownerType, ownerId, resource, id);
    }

    private String resolveCode(String ownerType, Long ownerId, String resource, Long id) {
        Long catalogId = resolveCatalogId(ownerType, ownerId);
        if ("items".equals(resource)) {
            return items.findById(catalogId, id).code();
        }
        if ("item-library".equals(ownerType)) {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND);
        }
        categories.findById(catalogId, id);
        return null;
    }

    private Long resolveCatalogId(String ownerType, Long ownerId) {
        return switch (ownerType) {
            case "item-library" -> {
                if (ownerId != 1L) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND);
                yield items.centralCatalogId();
            }
            case "companies" -> catalogs.findForCompany(ownerId).id();
            default -> catalogs.findForGroup(ownerId).id();
        };
    }

    private String storedKey(String resource, Long id) {
        if ("items".equals(resource)) {
            String key = itemRepository.findImageKey(id);
            if (key != null) return key;
        }
        return legacyKey(resource, id);
    }

    private String legacyKey(String resource, Long id) {
        return "possystem/" + resource + "/" + id + "/image";
    }
}
