package com.aiosnova.possystem.category;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

class CategoryImageTest {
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
    void resolvesCompanyAndGroupCategoriesBeforeAccessingStorage() throws Exception {
        var catalogs = mock(PosCatalogService.class);
        var categories = mock(CategoryService.class);
        var storage = mock(CategoryImageStorage.class);
        var companyCategory = mock(Category.class);
        var groupCategory = mock(Category.class);
        byte[] png = imageBytes("png");
        when(catalogs.findForCompany(4L)).thenReturn(new PosCatalog(40L, 4L, null));
        when(catalogs.findForGroup(4L)).thenReturn(new PosCatalog(41L, null, 4L));
        when(categories.findById(40L, 2L)).thenReturn(companyCategory);
        when(categories.findById(41L, 2L)).thenReturn(groupCategory);
        when(storage.read(groupCategory)).thenReturn(new CategoryImageStorage.SavedImage(png, "image/png"));

        var mvc = MockMvcBuilders.standaloneSetup(new CategoryImageController(categories, catalogs, storage)).build();
        mvc.perform(put("/api/companies/4/categories/2/image").contentType(MediaType.IMAGE_PNG).content(png))
                .andExpect(status().isNoContent());
        verify(storage).save(companyCategory, png);
        mvc.perform(get("/api/groups/4/categories/2/image"))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_PNG))
                .andExpect(content().bytes(png));
    }

    private static byte[] imageBytes(String format) throws Exception {
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), format, output);
        return output.toByteArray();
    }
}
