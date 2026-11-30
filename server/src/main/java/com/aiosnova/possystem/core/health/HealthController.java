package com.aiosnova.possystem.core.health;

import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
    private final String commit;

    public HealthController(@Value("${possystem.commit:local}") String commit) {
        this.commit = commit;
    }

    @GetMapping("/api/health")
    public Map<String, String> health() {
        return Map.of("status", "UP", "service", "possystem-server", "commit", commit);
    }
}
