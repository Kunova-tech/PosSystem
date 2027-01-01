package com.aiosnova.possystem.company;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CompanyProfile(
        @NotBlank @Size(max = 150) String name,
        @Size(max = 500) String address,
        @Size(max = 50) String phone,
        @Email @Size(max = 254) String email,
        @Size(max = 50) String ssmRegistrationNo,
        @Size(max = 50) String oldRegistrationNo,
        @Size(max = 50) String sstRegistrationNo,
        @Size(max = CompanyProfile.MAX_LOGO_DATA_LENGTH) String logo
) {
    static final int MAX_LOGO_BYTES = 512 * 1024;
    // The JPEG data URL prefix is 23 characters, followed by padded base64.
    static final int MAX_LOGO_DATA_LENGTH = 23 + 4 * ((MAX_LOGO_BYTES + 2) / 3);

    public CompanyProfile {
        name = trim(name);
        address = trim(address);
        phone = trim(phone);
        email = trim(email);
        ssmRegistrationNo = trim(ssmRegistrationNo);
        oldRegistrationNo = trim(oldRegistrationNo);
        sstRegistrationNo = trim(sstRegistrationNo);
    }

    private static String trim(String value) {
        return value == null ? "" : value.strip();
    }
}
