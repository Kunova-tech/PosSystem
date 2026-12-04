package com.aiosnova.possystem.item;

public class ItemCodeConflictException extends RuntimeException {
    public ItemCodeConflictException() {
        super("This item code is unavailable.");
    }
}
