package com.aiosnova.possystem;

import com.aiosnova.possystem.code.CodeGenerationController;
import com.aiosnova.possystem.code.CodeGenerationService;
import com.aiosnova.possystem.code.GeneratedCodeResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CodeGenerationControllerTest {
    private CodeGenerationService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = mock(CodeGenerationService.class);
        mvc = MockMvcBuilders.standaloneSetup(new CodeGenerationController(service)).build();
    }

    @Test
    void categoryEndpointPreservesLeadingZerosAsText() throws Exception {
        when(service.generateCategoryCode(1L)).thenReturn(new GeneratedCodeResponse("001"));
        var response = mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/categories/generate-code"))
                .andReturn().getResponse();
        assertEquals(200, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"code\":\"001\""));
    }

    @Test
    void itemEndpointAcceptsAnOptionalCategoryId() throws Exception {
        when(service.generateItemCode(1L, 2L)).thenReturn(new GeneratedCodeResponse("BEV-001"));
        when(service.generateItemCode(1L, null)).thenReturn(new GeneratedCodeResponse("001"));
        for (String categoryId : new String[]{"2", "null"}) {
            assertEquals(200, mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/items/generate-code")
                    .contentType(MediaType.APPLICATION_JSON).content("{\"categoryId\":" + categoryId + "}"))
                    .andReturn().getResponse().getStatus());
        }
        verify(service).generateItemCode(1L, 2L);
        verify(service).generateItemCode(1L, null);
    }

    @Test
    void invalidItemCategoryDoesNotReachTheService() throws Exception {
        assertEquals(400, mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/items/generate-code")
                .contentType(MediaType.APPLICATION_JSON).content("{\"categoryId\":-1}"))
                .andReturn().getResponse().getStatus());
        verify(service, never()).generateItemCode(any(), any());
    }
}
