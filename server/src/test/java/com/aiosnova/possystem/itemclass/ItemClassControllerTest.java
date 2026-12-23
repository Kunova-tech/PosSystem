package com.aiosnova.possystem.itemclass;

import java.util.List;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ItemClassControllerTest {
    private final ItemClassService service = mock(ItemClassService.class);
    private MockMvc mvc;
    private static final String BODY = """
            {"code":"SUG","name":"Sugar","classType":"REMARK",
             "options":[{"remarkText":"Less","displayOrder":0,"status":"ACTIVE"}]}
            """;

    @BeforeEach
    void setUp() {
        var catalogs = mock(PosCatalogService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        when(catalogs.findForGroup(1L)).thenReturn(new PosCatalog(202L, null, 1L));
        var reads = new ItemClassReadService(catalogs, service);
        mvc = MockMvcBuilders.standaloneSetup(new ItemClassController(service, catalogs, reads),
                new GroupItemClassController(service, catalogs, reads)).build();
    }

    @ParameterizedTest
    @ValueSource(strings = {"companies", "groups"})
    void routesAllOperationsThroughResolvedCatalog(String owner) throws Exception {
        String path = "/api/" + owner + "/1/item-classes";
        Long catalog = owner.equals("companies") ? 101L : 202L;
        var row = new ItemClass(3L, catalog, "SUG", "Sugar", ItemClassType.REMARK,
                null, "ACTIVE", null, null, null);
        var result = ItemClassResponse.from(row, List.of());
        when(service.create(eq(catalog), any())).thenReturn(result);
        when(service.findAll(catalog)).thenReturn(List.of(new ItemClassSummary(row, 3)));
        when(service.findSelectableItems(catalog)).thenReturn(List.of(new SelectableItem(9L, catalog, "TEA", "Tea")));
        mvc.perform(get(path + "/selectable-items")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(9)).andExpect(jsonPath("$[0].prices").doesNotExist());
        when(service.findById(catalog, 3L)).thenReturn(result);
        mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isCreated()).andExpect(header().string("Location", path + "/3"));
        mvc.perform(get(path)).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(3))
                .andExpect(jsonPath("$[0].catalogId").value(catalog.intValue()))
                .andExpect(jsonPath("$[0].optionCount").value(3))
                .andExpect(jsonPath("$[0].itemClass").doesNotExist());
        mvc.perform(get(path + "/3")).andExpect(status().isOk()).andExpect(jsonPath("$.options").isArray());
        mvc.perform(put(path + "/3").contentType(MediaType.APPLICATION_JSON)
                .content(BODY.replace("\"code\"", "\"status\":\"INACTIVE\",\"code\"")))
                .andExpect(status().isOk());
        verify(service).update(eq(catalog), eq(3L), argThat(request -> request.status().equals("INACTIVE")));
        mvc.perform(delete(path + "/3")).andExpect(status().isNoContent());
        verify(service).delete(catalog, 3L);
    }

    @ParameterizedTest
    @ValueSource(strings = {"companies", "groups"})
    void invalidPriceNeverReachesService(String owner) throws Exception {
        mvc.perform(post("/api/" + owner + "/1/item-classes").contentType(MediaType.APPLICATION_JSON)
                .content(BODY.replace("\"displayOrder\"", "\"additionalPrice\":-1,\"displayOrder\"")))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }
}
