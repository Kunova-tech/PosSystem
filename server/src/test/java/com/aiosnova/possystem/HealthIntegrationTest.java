package com.aiosnova.possystem;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.springframework.core.io.support.ResourcePropertySource;
import org.springframework.core.env.MapPropertySource;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.availability.LivenessState;
import org.springframework.boot.availability.ReadinessState;
import java.util.Map;
import org.springframework.mock.web.MockServletContext;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HealthIntegrationTest {
    private static AnnotationConfigWebApplicationContext context;
    private static MockMvc mvc;

    @BeforeAll
    static void startServer() throws Exception {
        // Exercise Spring's real request mappings without binding a TCP port.
        context = new AnnotationConfigWebApplicationContext();
        context.setServletContext(new MockServletContext());
        context.getEnvironment().getPropertySources()
            .addLast(new ResourcePropertySource("classpath:application.properties"));
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test",
            Map.of("management.endpoint.health.show-details", "always")));
        context.register(PosSystemApplication.class);
        context.refresh();
        // SpringApplication normally publishes these after starting the server.
        AvailabilityChangeEvent.publish(context, LivenessState.CORRECT);
        AvailabilityChangeEvent.publish(context, ReadinessState.ACCEPTING_TRAFFIC);
        mvc = MockMvcBuilders.webAppContextSetup(context).build();
    }

    @AfterAll
    static void stopServer() {
        if (context != null) context.close();
    }

    private MockHttpServletResponse get(String path) throws Exception {
        return mvc.perform(MockMvcRequestBuilders.get(path)).andReturn().getResponse();
    }

    @Test
    void deploymentHealthChecksAreAvailable() throws Exception {
        var api = get("/api/health");
        assertEquals(200, api.getStatus());
        assertTrue(api.getContentAsString().contains("\"status\":\"UP\""));
        assertTrue(api.getContentAsString().contains("\"service\":\"possystem-server\""));
        var actuator = get("/actuator/health");
        assertEquals(200, actuator.getStatus(), actuator.getContentAsString());
        assertTrue(actuator.getContentAsString().contains("\"status\":\"UP\""));
    }

    @Test
    void unimplementedBusinessAndManagementRoutesAreNotExposed() throws Exception {
        assertEquals(404, get("/api/employees").getStatus());
        assertEquals(404, get("/actuator/env").getStatus());
    }
}
