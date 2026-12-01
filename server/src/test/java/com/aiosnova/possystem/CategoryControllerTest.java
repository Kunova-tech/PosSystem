package com.aiosnova.possystem;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryController;
import com.aiosnova.possystem.category.CategoryService;
import com.aiosnova.possystem.category.UpdateCategoryRequest;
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
        mvc = MockMvcBuilders.standaloneSetup(new CategoryController(service)).build();
    }

    @Test
    void updateEndpointSurvivesPackageMigration() throws Exception {
        when(service.update(eq(1L), eq(7L), any(UpdateCategoryRequest.class)))
                .thenReturn(new Category(7L, 1L, null, "FOOD", "Food", null,
                        null, 0, "ACTIVE", null, null));

        var response = mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/categories/7")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"code":"FOOD","name":"Food","parentId":null,"status":"ACTIVE"}
                        """)).andReturn().getResponse();

        assertEquals(200, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"code\":\"FOOD\""));
        verify(service).update(eq(1L), eq(7L), any(UpdateCategoryRequest.class));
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
    void deleteEndpointSurvivesPackageMigration() throws Exception {
        var response = mvc.perform(MockMvcRequestBuilders.delete("/api/companies/1/categories/7"))
                .andReturn().getResponse();

        assertEquals(204, response.getStatus());
        assertEquals("", response.getContentAsString());
        verify(service).delete(1L, 7L);
    }

    @Test
    void deletePreservesConflictResponse() throws Exception {
        doThrow(new ResponseStatusException(HttpStatus.CONFLICT, "Category has children."))
                .when(service).delete(1L, 7L);

        var response = mvc.perform(MockMvcRequestBuilders.delete("/api/companies/1/categories/7"))
                .andReturn().getResponse();

        assertEquals(409, response.getStatus());
    }
}
