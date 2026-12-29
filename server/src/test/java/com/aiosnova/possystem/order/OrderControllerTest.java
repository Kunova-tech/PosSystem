package com.aiosnova.possystem.order;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class OrderControllerTest {
    @Test void companyAndGroupRequestsUseTheirResolvedCatalogs() throws Exception {
        var catalogs = mock(PosCatalogService.class);
        var orders = mock(OrderService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        when(catalogs.findForGroup(1L)).thenReturn(new PosCatalog(202L, null, 1L));
        when(orders.list(101L)).thenReturn(List.of());
        when(orders.list(202L)).thenReturn(List.of());
        var mvc = MockMvcBuilders.standaloneSetup(new OrderController(catalogs, orders)).build();
        mvc.perform(get("/api/companies/1/orders")).andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/groups/1/orders")).andExpect(status().isOk());
        verify(orders).list(101L); verify(orders).list(202L);
    }
    @Test void historyResolvesCompanyAndGroupCatalogsWithoutCaching() throws Exception {
        var catalogs = mock(PosCatalogService.class);
        var orders = mock(OrderService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        when(catalogs.findForGroup(1L)).thenReturn(new PosCatalog(202L, null, 1L));
        when(orders.history(anyLong())).thenReturn(List.of());
        var mvc = MockMvcBuilders.standaloneSetup(new OrderController(catalogs, orders)).build();
        mvc.perform(get("/api/companies/1/orders/history")).andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/groups/1/orders/history")).andExpect(status().isOk());
        verify(orders).history(101L); verify(orders).history(202L);
    }
    @Test void malformedOrdersAreRejectedBeforeTheyReachTheService() throws Exception {
        var catalogs = mock(PosCatalogService.class);
        var orders = mock(OrderService.class);
        var mvc = MockMvcBuilders.standaloneSetup(new OrderController(catalogs, orders)).build();
        for (String body : List.of(
                "{}",
                "{\"requestKey\":\"00000000-0000-4000-8000-000000000001\",\"tableId\":1,\"note\":\"\",\"units\":[]}",
                "{\"requestKey\":\"00000000-0000-4000-8000-000000000001\",\"tableId\":1,\"note\":\"\",\"units\":[{\"itemId\":7,\"expectedPrice\":-1,\"selections\":[]}]}")) {
            mvc.perform(post("/api/companies/1/orders").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
        }
        verifyNoInteractions(orders);
    }
}
