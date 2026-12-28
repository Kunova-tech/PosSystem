package com.aiosnova.possystem.itemclass;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public class OpenItemPricingConflictException extends ResponseStatusException {
    public OpenItemPricingConflictException() {
        super(HttpStatus.CONFLICT, "Open items cannot supply a chooser price.");
    }
}
