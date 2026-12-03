# Database structure

I designed the development server and ESP32 firmware to use the same CSV columns. In this guide, I'll explain where each copy lives and what each field represents.

## Development storage and ESP32 storage

I keep the development server's CSV files under `backend/data/` and the ESP32 #1 database under `/csv/` on its SD card. ESP32 #2 sends live sensor readings and status to ESP32 #1 over UART; it is not a database host. In my measurement flow, the dashboard holds samples in memory until each sensor confirms five consecutive stable readings. ESP32 #1 verifies the submitted sequences against recent UART history and calculates the saved averages; only the averages and BMI go into the existing measurement schema. I do not persist raw samples.

### `users.csv`

`id,username,password_hash,full_name,role,status,created_at`

I store either bcrypt or PBKDF2-SHA256 in `password_hash`; the PBKDF2 format is `pbkdf2_sha256$120000$<32 hex salt>$<64 hex key>`. My development server accepts both formats and permits `staff`, `doctor`, `admin`, and `superadmin` roles. ESP32 #1 accepts PBKDF2-SHA256 and the same CSV roles; active status must be `active` or `enabled`. I configure the firmware's built-in superadmin credentials in the ignored `secrets.h`, not in this CSV. Both dashboards provide superadmin-only account management for their local `users.csv`; new accounts use the shared PBKDF2-SHA256 format, and neither API returns password hashes. Student profiles never receive login accounts.

### `students.csv`

`student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date`

### `measurements.csv`

`measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source`

Weight is recorded in kilograms and height in centimeters. The server validates ranges and computes BMI from the accepted readings. Child and adolescent BMI interpretation requires age- and sex-specific clinical guidance; the category field is a screening label, not a diagnosis.

### `research_evaluations.csv`

`evaluation_id,student_id,measurement_id,automated_weight,reference_weight,automated_height,reference_height,automated_bmi,reference_bmi,measurement_date,evaluator,absolute_error,absolute_percentage_error`

### `logs.csv`

`log_id,timestamp,event,details`

## Data integrity

- Startup creates only missing or empty files and does not replace existing rows.
- ESP32 superadmin account-management changes and student profile updates/deletes use a temporary CSV and backup recovery; the development server replaces CSV files through a temporary file.
- Student profile updates and deletes use the same temporary-file/backup recovery pattern; student creation and measurements/evaluations append CSV-escaped rows.
- CSV values are escaped when records are written.
- Student and QR IDs are unique.
- Students with measurement history cannot be deleted.
- Research evaluations must reference an existing measurement belonging to the selected student.
- ESP32 #1 must have a mounted SD card before it can persist records.
