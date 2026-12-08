package com.aiosnova.possystem;

import com.aiosnova.possystem.code.CodeGenerationController;
import com.aiosnova.possystem.code.CodeGenerationService;
import com.aiosnova.possystem.code.GeneratedCodeResponse;
import com.aiosnova.possystem.code.GroupCodeGenerationController;
import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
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
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;

class CodeGenerationControllerTest {
    private CodeGenerationService service;
    private PosCatalogService catalogs;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = mock(CodeGenerationService.class);
        catalogs = mock(PosCatalogService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        when(catalogs.findForGroup(1L)).thenReturn(new PosCatalog(202L, null, 1L));
        mvc = MockMvcBuilders.standaloneSetup(new CodeGenerationController(service, catalogs),
                new GroupCodeGenerationController(service, catalogs)).build();
    }

    private String base(boolean group) {
        return group ? "/api/groups/1" : "/api/companies/1";
    }

    private long catalogId(boolean group) {
        return group ? 202L : 101L;
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void categoryEndpointPreservesLeadingZerosAndUsesResolvedCatalog(boolean group) throws Exception {
        when(service.generateCategoryCode(catalogId(group))).thenReturn(new GeneratedCodeResponse("001"));
        var response = mvc.perform(MockMvcRequestBuilders.post(base(group) + "/categories/generate-code"))
                .andReturn().getResponse();
        assertEquals(200, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"code\":\"001\""));
        verify(service).generateCategoryCode(catalogId(group));
        verifyNoMoreInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void itemEndpointAcceptsAnOptionalCategoryId(boolean group) throws Exception {
        when(service.generateItemCode(catalogId(group), 2L)).thenReturn(new GeneratedCodeResponse("BEV-001"));
        when(service.generateItemCode(catalogId(group), null)).thenReturn(new GeneratedCodeResponse("001"));
        for (String categoryId : new String[]{"2", "null"}) {
            assertEquals(200, mvc.perform(MockMvcRequestBuilders.post(base(group) + "/items/generate-code")
                    .contentType(MediaType.APPLICATION_JSON).content("{\"categoryId\":" + categoryId + "}"))
                    .andReturn().getResponse().getStatus());
        }
        verify(service).generateItemCode(catalogId(group), 2L);
        verify(service).generateItemCode(catalogId(group), null);
        verifyNoMoreInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void invalidItemCategoryDoesNotReachTheService(boolean group) throws Exception {
        assertEquals(400, mvc.perform(MockMvcRequestBuilders.post(base(group) + "/items/generate-code")
                .contentType(MediaType.APPLICATION_JSON).content("{\"categoryId\":-1}"))
                .andReturn().getResponse().getStatus());
        verify(service, never()).generateItemCode(any(), any());
        verifyNoInteractions(catalogs);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void missingOrInactiveOwnerCannotPreviewCodes(boolean group) throws Exception {
        if (group) when(catalogs.findForGroup(1L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        else when(catalogs.findForCompany(1L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        assertEquals(404, mvc.perform(MockMvcRequestBuilders.post(base(group) + "/categories/generate-code"))
                .andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(MockMvcRequestBuilders.post(base(group) + "/items/generate-code")
                .contentType(MediaType.APPLICATION_JSON).content("{\"categoryId\":null}"))
                .andReturn().getResponse().getStatus());
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void invalidOwnerIdsAreRejectedBeforeGenerating(boolean group) throws Exception {
        String path = group ? "/api/groups/0" : "/api/companies/0";
        if (group) when(catalogs.findForGroup(0L)).thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST));
        else when(catalogs.findForCompany(0L)).thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST));
        assertEquals(400, mvc.perform(MockMvcRequestBuilders.post(path + "/categories/generate-code"))
                .andReturn().getResponse().getStatus());
        verifyNoInteractions(service);
    }
}
