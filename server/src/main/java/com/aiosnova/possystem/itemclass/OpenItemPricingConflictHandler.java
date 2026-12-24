package com.aiosnova.possystem.itemclass;

import java.util.Map;

import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.http.ResponseEntity;

@RestControllerAdvice
public class OpenItemPricingConflictHandler {
    @ExceptionHandler(OpenItemPricingConflictException.class)
    public ResponseEntity<Map<String, String>> handleConflict(OpenItemPricingConflictException conflict) {
        return ResponseEntity.status(conflict.getStatusCode()).body(Map.of("message", conflict.getReason()));
    }
}
