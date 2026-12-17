package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/categories/{categoryId}/image")
class CategoryImageController {
    private final CategoryService categories;
    private final PosCatalogService catalogs;
    private final CategoryImageStorage images;

    CategoryImageController(CategoryService categories, PosCatalogService catalogs, CategoryImageStorage images) {
        this.categories = categories;
        this.catalogs = catalogs;
        this.images = images;
    }

    @PutMapping(consumes = {MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE})
    ResponseEntity<Void> save(@PathVariable String ownerType, @PathVariable Long ownerId,
                              @PathVariable Long categoryId, HttpServletRequest request) throws IOException {
        Category category = findCategory(ownerType, ownerId, categoryId);
        byte[] bytes = request.getInputStream().readNBytes(CategoryImageStorage.MAX_BYTES + 1);
        images.save(category, bytes);
        return ResponseEntity.noContent().build();
    }

    @GetMapping
    ResponseEntity<byte[]> read(@PathVariable String ownerType, @PathVariable Long ownerId,
                                @PathVariable Long categoryId) {
        var image = images.read(findCategory(ownerType, ownerId, categoryId));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(image.contentType()))
                .body(image.bytes());
    }

    private Category findCategory(String ownerType, Long ownerId, Long categoryId) {
        var catalog = "companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId);
        return categories.findById(catalog.id(), categoryId);
    }
}
