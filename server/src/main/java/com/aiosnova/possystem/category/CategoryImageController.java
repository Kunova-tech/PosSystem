package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.item.ItemService;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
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
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/{resource:categories|items}/{id}/image")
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
        String code = resolveCode(ownerType, ownerId, resource, id);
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
        resolveCode(ownerType, ownerId, resource, id);
        String key = storedKey(resource, id);
        if (!key.equals(legacyKey(resource, id))) {
            images.delete(legacyKey(resource, id));
        }
        images.delete(key);
        return ResponseEntity.noContent().build();
    }

    @GetMapping
    ResponseEntity<byte[]> read(@PathVariable String ownerType, @PathVariable Long ownerId,
                                @PathVariable String resource, @PathVariable Long id) {
        resolveCode(ownerType, ownerId, resource, id);
        var image = images.read(storedKey(resource, id));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(image.contentType()))
                .body(image.bytes());
    }

    private String resolveCode(String ownerType, Long ownerId, String resource, Long id) {
        var catalog = "companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId);
        if ("items".equals(resource)) {
            return items.findById(catalog.id(), id).code();
        }
        categories.findById(catalog.id(), id);
        return null;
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
