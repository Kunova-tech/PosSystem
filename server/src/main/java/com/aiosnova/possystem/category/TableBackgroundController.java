package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("database")
@RequestMapping("/api/pos-catalogs/{catalogId}/table-background")
class TableBackgroundController {
    private final PosCatalogService catalogs;
    private final CategoryImageStorage images;
    @org.springframework.beans.factory.annotation.Autowired
    private com.aiosnova.possystem.order.OrderSocket socket;

    TableBackgroundController(PosCatalogService catalogs, CategoryImageStorage images) {
        this.catalogs = catalogs;
        this.images = images;
    }

    private String key(Long catalogId, boolean original) {
        catalogs.findById(catalogId);
        return "possystem/table-backgrounds/" + catalogId + (original ? "/original" : "/image");
    }

    @PutMapping(consumes = {MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE})
    ResponseEntity<Void> save(@PathVariable Long catalogId, @RequestParam(defaultValue = "false") boolean original, HttpServletRequest request) throws IOException {
        String key = key(catalogId, original);
        byte[] bytes = request.getInputStream().readNBytes(CategoryImageStorage.MAX_BYTES + 1);
        images.save(key, bytes);
        if (!original && socket != null) socket.backgroundChanged(catalogId);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    @GetMapping
    ResponseEntity<byte[]> read(@PathVariable Long catalogId, @RequestParam(defaultValue = "false") boolean original) {
        String key = key(catalogId, original);
        try {
            var image = images.read(key);
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .header("X-Content-Type-Options", "nosniff")
                    .contentType(MediaType.parseMediaType(image.contentType())).body(image.bytes());
        } catch (ResponseStatusException exception) {
            if (exception.getStatusCode().value() != 404) throw exception;
            return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
        }
    }

    @DeleteMapping
    ResponseEntity<Void> remove(@PathVariable Long catalogId) {
        images.delete(key(catalogId, false));
        images.delete(key(catalogId, true));
        if (socket != null) socket.backgroundChanged(catalogId);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }
}
