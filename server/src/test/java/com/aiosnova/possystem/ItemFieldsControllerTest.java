package com.aiosnova.possystem;

import com.aiosnova.possystem.item.ItemController;
import com.aiosnova.possystem.item.ItemListService;
import com.aiosnova.possystem.item.ItemCodeConflictException;
import com.aiosnova.possystem.item.CreateItemRequest;
import com.aiosnova.possystem.item.ItemNameConflictException;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.ItemQuantityConflictException;
import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import java.math.BigDecimal;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.times;

class ItemFieldsControllerTest {
    private ItemService service;
    private MockMvc mvc;

    private String body(String name, String quantity, String expected) {
        return """
                {"code":"COFFEE","name":"%s","description":"Coffee","uomCode":"CUP",
                 "itemQuantity":%s,"expectedItemQuantity":%s,"status":"ACTIVE",
                 "weighingItem":false,"lotTracking":false,"openItem":false,
                 "prices":[{"priceName":"Regular","sellingPrice":10,"isDefault":true}]}
                """.formatted(name, quantity, expected);
    }

    @BeforeEach
    void setUp() {
        service = mock(ItemService.class);
        var catalogs = mock(PosCatalogService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        mvc = MockMvcBuilders.standaloneSetup(
                new ItemController(service, catalogs, new ItemListService(catalogs, service))).build();
    }

    @Test
    void codeConflictsReturnTheMessageUsedByInlineValidation() throws Exception {
        when(service.create(any(), any())).thenThrow(new ItemCodeConflictException());
        when(service.update(any(), any(), any())).thenThrow(new ItemCodeConflictException());
        for (var request : new MockHttpServletRequestBuilder[]{
                MockMvcRequestBuilders.post("/api/companies/1/items"),
                MockMvcRequestBuilders.put("/api/companies/1/items/7")}) {
            var response = mvc.perform(request.contentType(MediaType.APPLICATION_JSON)
                    .content(body("Coffee", "0", "0"))).andReturn().getResponse();
            assertEquals(409, response.getStatus());
            assertTrue(response.getContentAsString().contains("\"message\":\"This item code is unavailable.\""));
        }
    }

    @Test
    void nameConflictsReturnTheMessageUsedByInlineValidation() throws Exception {
        when(service.create(any(), any())).thenThrow(new ItemNameConflictException());
        var response = mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/items")
                .contentType(MediaType.APPLICATION_JSON).content(body("Coffee", "0", "null")))
                .andReturn().getResponse();
        assertEquals(409, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"message\":\"Item name is already in use.\""));
    }

    @Test
    void staleStockConflictsReturnAnActionableMessage() throws Exception {
        when(service.update(any(), any(), any())).thenThrow(new ItemQuantityConflictException());
        var response = mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/items/7")
                .contentType(MediaType.APPLICATION_JSON).content(body("Coffee", "30", "25")))
                .andReturn().getResponse();
        assertEquals(409, response.getStatus());
        assertTrue(response.getContentAsString().contains("Item quantity changed. Reopen the item before saving."));
    }

    @Test
    void decimalItemQuantitiesReachTheServiceWithoutRounding() throws Exception {
        when(service.create(any(), any())).thenThrow(new ItemNameConflictException());
        String[] quantities = {"0", "25.0", "0.125", "99999999999.999"};
        for (String quantity : quantities) {
            assertEquals(409, mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/items")
                    .contentType(MediaType.APPLICATION_JSON).content(body("Coffee", quantity, "null")))
                    .andReturn().getResponse().getStatus());
        }
        var requests = ArgumentCaptor.forClass(CreateItemRequest.class);
        verify(service, times(quantities.length)).create(any(), requests.capture());
        for (int index = 0; index < quantities.length; index++) {
            assertEquals(0, requests.getAllValues().get(index).itemQuantity().compareTo(new BigDecimal(quantities[index])));
        }
    }

    @Test
    void invalidFieldsAreRejectedBeforeTheServiceRuns() throws Exception {
        for (String json : new String[]{body("", "0", "null"), body("A".repeat(151), "0", "null"),
                body("Coffee", "-1", "null"), body("Coffee", "1.0001", "null"),
                body("Coffee", "100000000000", "null"), body("Coffee", "null", "null")}) {
            assertEquals(400, mvc.perform(MockMvcRequestBuilders.post("/api/companies/1/items")
                    .contentType(MediaType.APPLICATION_JSON).content(json)).andReturn().getResponse().getStatus());
        }
        for (String expected : new String[]{"null", "1.0001", "100000000000", "-1"}) {
            assertEquals(400, mvc.perform(MockMvcRequestBuilders.put("/api/companies/1/items/7")
                    .contentType(MediaType.APPLICATION_JSON).content(body("Coffee", "30", expected)))
                    .andReturn().getResponse().getStatus());
        }
        verifyNoInteractions(service);
    }
}
