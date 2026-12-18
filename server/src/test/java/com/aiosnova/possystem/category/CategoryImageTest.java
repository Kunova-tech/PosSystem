package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.item.ItemResponse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

class CategoryImageTest {
    @Test
    void unavailableLocalStorageDoesNotBlockStartup() throws Exception {
        int port;
        try (var socket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            port = socket.getLocalPort();
        }
        var environment = new MockEnvironment()
                .withProperty("AVATAR_S3_BUCKET", "test-bucket")
                .withProperty("AVATAR_S3_REGION", "us-east-1")
                .withProperty("AVATAR_S3_ENDPOINT", "http://127.0.0.1:" + port)
                .withProperty("AVATAR_S3_ACCESS_KEY", "test-key")
                .withProperty("AVATAR_S3_SECRET_KEY", "test-secret");
        var storage = new CategoryImageStorage(environment);
        try {
            storage.run(new DefaultApplicationArguments());
        } finally {
            storage.close();
        }
    }

    @Test
    void validatesImageBytesAndSize() throws Exception {
        assertEquals("image/png", CategoryImageStorage.validatedContentType(imageBytes("png")));
        assertEquals("image/jpeg", CategoryImageStorage.validatedContentType(imageBytes("jpeg")));
        assertEquals(415, assertThrows(ResponseStatusException.class,
                () -> CategoryImageStorage.validatedContentType(new byte[] {1, 2, 3})).getStatusCode().value());
        assertEquals(413, assertThrows(ResponseStatusException.class,
                () -> CategoryImageStorage.validatedContentType(new byte[CategoryImageStorage.MAX_BYTES + 1])).getStatusCode().value());
    }

    @Test
    void acceptsPngAtFiftyMegabyteLimit() throws Exception {
        byte[] png = java.util.Arrays.copyOf(imageBytes("png"), 50_000_000);
        assertEquals("image/png", CategoryImageStorage.validatedContentType(png));
    }

    @Test
    void resolvesCompanyAndGroupCatalogEntriesBeforeAccessingStorage() throws Exception {
        var catalogs = mock(PosCatalogService.class);
        var categories = mock(CategoryService.class);
        var storage = mock(CategoryImageStorage.class);
        var items = mock(ItemService.class);
        var itemRepository = mock(ItemRepository.class);
        var item = mock(ItemResponse.class);
        when(item.code()).thenReturn("C01-002");
        when(items.findById(41L, 2L)).thenReturn(item);
        when(items.findById(40L, 2L)).thenReturn(item);
        byte[] png = imageBytes("png");
        when(catalogs.findForCompany(4L)).thenReturn(new PosCatalog(40L, 4L, null));
        when(catalogs.findForGroup(4L)).thenReturn(new PosCatalog(41L, null, 4L));
        when(storage.read("possystem/categories/2/image")).thenReturn(new CategoryImageStorage.SavedImage(png, "image/png"));

        var mvc = MockMvcBuilders.standaloneSetup(new CategoryImageController(categories, items, catalogs, storage, itemRepository)).build();
        mvc.perform(put("/api/companies/4/categories/2/image").contentType(MediaType.IMAGE_PNG).content(png))
                .andExpect(status().isNoContent());
        verify(categories).findById(40L, 2L);
        verify(storage).save("possystem/categories/2/image", png);
        mvc.perform(get("/api/groups/4/categories/2/image"))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_PNG))
                .andExpect(content().bytes(png));
        verify(categories).findById(41L, 2L);

        mvc.perform(put("/api/groups/4/items/2/image").contentType(MediaType.IMAGE_PNG).content(png))
                .andExpect(status().isNoContent());
        verify(items).findById(41L, 2L);
        verify(storage).save("possystem/items/2", png);
        verify(itemRepository).setImageKey(2L, "possystem/items/2");
        when(storage.read("possystem/items/2/image")).thenReturn(new CategoryImageStorage.SavedImage(png, "image/png"));
        mvc.perform(get("/api/companies/4/items/2/image"))
                .andExpect(status().isOk()).andExpect(content().bytes(png));
        verify(items).findById(40L, 2L);
    }

    private static byte[] imageBytes(String format) throws Exception {
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), format, output);
        return output.toByteArray();
    }
}

