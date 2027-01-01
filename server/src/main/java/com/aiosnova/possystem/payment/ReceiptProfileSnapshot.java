package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.ReceiptProfile;

/** Versioned JSON stored separately from the merchant name and catalog-scoped logo. */
record ReceiptProfileSnapshot(int version, String address, String phone, String email,
                              String ssmRegistrationNo, String oldRegistrationNo, String sstRegistrationNo) {
    private static final int VERSION = 1;

    ReceiptProfileSnapshot {
        if (version != VERSION) throw new IllegalArgumentException("Unsupported receipt profile version.");
    }

    static ReceiptProfileSnapshot capture(ReceiptProfile profile) {
        return new ReceiptProfileSnapshot(VERSION, profile.address(), profile.phone(), profile.email(),
                profile.ssmRegistrationNo(), profile.oldRegistrationNo(), profile.sstRegistrationNo());
    }

    ReceiptProfile restore(String savedLogo) {
        return new ReceiptProfile(address, phone, email, savedLogo,
                ssmRegistrationNo, oldRegistrationNo, sstRegistrationNo);
    }
}
