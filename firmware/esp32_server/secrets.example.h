#ifndef CLINIC_SECRETS_EXAMPLE_H
#define CLINIC_SECRETS_EXAMPLE_H

// Copy to secrets.h, set local credentials, and keep secrets.h out of source control.
#define CLINIC_AP_PASSWORD "REPLACE_WITH_UNIQUE_WIFI_PASSWORD"
#define CLINIC_SUPERADMIN_USERNAME "clinicadmin"
#define CLINIC_SUPERADMIN_PASSWORD_HASH "REPLACE_WITH_PBKDF2_SHA256_HASH"

#endif
