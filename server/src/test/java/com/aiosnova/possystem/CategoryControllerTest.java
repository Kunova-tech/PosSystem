package com.aiosnova.possystem;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryController;
import com.aiosnova.possystem.category.CategoryReadService;
import com.aiosnova.possystem.category.CategoryService;
import com.aiosnova.possystem.category.CreateCategoryRequest;
import com.aiosnova.possystem.category.UpdateCategoryRequest;
import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CategoryControllerTest {
    private CategoryService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = mock(CategoryService.class);
        var catalogs = mock(PosCatalogService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        mvc = MockMvcBuilders.standaloneSetup(
                new CategoryController(service, catalogs, new CategoryReadService(catalogs, service))).build();
    }

    @Test
    void updateEndpointSurvivesPackageMigration() throws Exception {
        when(service.update(eq(101L), eq(7L), any(UpdateCategoryRequest.class)))
                .thenReturn(new Category(7L, 101L, null, "FOOD", "Food", null,
                        null, 0, "ACTIVE", null, null));

        var response = mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/categories/7")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"code":"FOOD","name":"Food","parentId":null,"status":"ACTIVE"}
                        """)).andReturn().getResponse();

        assertEquals(200, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"code\":\"FOOD\""));
        verify(service).update(eq(101L), eq(7L), any(UpdateCategoryRequest.class));
    }

    @Test
    void invalidUpdateIsRejectedBeforeCallingService() throws Exception {
        var response = mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/categories/7")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"code":"FOOD","name":"","status":"ACTIVE"}
                        """)).andReturn().getResponse();

        assertEquals(400, response.getStatus());
        verify(service, never()).update(any(), any(), any());
    }

    @Test
    void createAndUpdateAccept150CharacterNames() throws Exception {
        String name = "N".repeat(150);
        Category saved = new Category(7L, 101L, null, "FOOD", name, null,
                null, 0, "ACTIVE", null, null);
        when(service.create(eq(101L), any(CreateCategoryRequest.class))).thenReturn(saved);
        when(service.update(eq(101L), eq(7L), any(UpdateCategoryRequest.class))).thenReturn(saved);
        String body = "{\"code\":\"FOOD\",\"name\":\"" + name + "\",\"status\":\"ACTIVE\"}";
        assertEquals(201, mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/categories")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
        assertEquals(200, mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/categories/7")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
    }

    @Test
    void createAndUpdateReject151CharacterNames() throws Exception {
        String body = "{\"code\":\"FOOD\",\"name\":\"" + "N".repeat(151) + "\",\"status\":\"ACTIVE\"}";
        assertEquals(400, mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/categories")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/categories/7")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
        verify(service, never()).create(any(), any());
        verify(service, never()).update(any(), any(), any());
    }

    @Test
    void deleteEndpointSurvivesPackageMigration() throws Exception {
        var response = mvc.perform(MockMvcRequestBuilders.delete("/api/companies/1/categories/7"))
                .andReturn().getResponse();

        assertEquals(204, response.getStatus());
        assertEquals("", response.getContentAsString());
        verify(service).delete(101L, 7L);
    }

    @Test
    void deletePreservesConflictResponse() throws Exception {
        doThrow(new ResponseStatusException(HttpStatus.CONFLICT, "Category has children."))
                .when(service).delete(101L, 7L);

        var response = mvc.perform(MockMvcRequestBuilders.delete("/api/companies/1/categories/7"))
                .andReturn().getResponse();

        assertEquals(409, response.getStatus());
    }
}
