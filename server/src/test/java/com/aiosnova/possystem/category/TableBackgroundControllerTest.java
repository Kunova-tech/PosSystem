package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TableBackgroundControllerTest {
    private final PosCatalogService catalogs = mock(PosCatalogService.class);
    private final CategoryImageStorage images = mock(CategoryImageStorage.class);
    private final TableBackgroundController controller = new TableBackgroundController(catalogs, images);

    @Test
    void uploadAndReadUseACatalogSpecificS3Key() throws Exception {
        byte[] bytes = {1, 2, 3};
        var request = new MockHttpServletRequest();
        request.setContent(bytes);
        assertEquals(204, controller.save(2L, false, request).getStatusCode().value());
        verify(catalogs).findById(2L);
        verify(images).save("possystem/table-backgrounds/2/image", bytes);
        when(images.read("possystem/table-backgrounds/2/image"))
                .thenReturn(new CategoryImageStorage.SavedImage(bytes, "image/jpeg"));
        var response = controller.read(2L, false);
        assertArrayEquals(bytes, response.getBody());
        assertEquals("no-store", response.getHeaders().getCacheControl());
        assertEquals("image/jpeg", response.getHeaders().getContentType().toString());
    }

    @Test
    void missingImageReturnsNoContentButStorageFailuresAreNotHidden() {
        when(images.read("possystem/table-backgrounds/2/image"))
                .thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        assertEquals(204, controller.read(2L, false).getStatusCode().value());
        doThrow(new ResponseStatusException(HttpStatus.BAD_GATEWAY))
                .when(images).read("possystem/table-backgrounds/2/image");
        assertEquals(502, assertThrows(ResponseStatusException.class,
                () -> controller.read(2L, false)).getStatusCode().value());
    }

    @Test
    void invalidCatalogCannotAccessStorage() {
        when(catalogs.findById(99L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        assertThrows(ResponseStatusException.class, () -> controller.read(99L, false));
        assertThrows(ResponseStatusException.class, () -> controller.remove(99L));
        verifyNoInteractions(images);
    }

    @Test
    void removalTargetsOnlyTheSelectedCatalog() {
        assertEquals(204, controller.remove(3L).getStatusCode().value());
        verify(images).delete("possystem/table-backgrounds/3/image");
        verify(images).delete("possystem/table-backgrounds/3/original");
    }
    @Test
    void originalIsSavedAndReadSeparatelyFromTheDisplayedImage() throws Exception {
        byte[] bytes = {4, 5, 6};
        var request = new MockHttpServletRequest();
        request.setContent(bytes);
        assertEquals(204, controller.save(2L, true, request).getStatusCode().value());
        verify(images).save("possystem/table-backgrounds/2/original", bytes);
        verify(images, never()).save(eq("possystem/table-backgrounds/2/image"), any());
        when(images.read("possystem/table-backgrounds/2/original"))
                .thenReturn(new CategoryImageStorage.SavedImage(bytes, "image/png"));
        assertArrayEquals(bytes, controller.read(2L, true).getBody());
    }
}
