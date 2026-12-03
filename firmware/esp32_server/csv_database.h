#ifndef CSV_DATABASE_H
#define CSV_DATABASE_H

#include "config.h"
#include <SPI.h>
#include <SD.h>
#include <string.h>

class CSVDatabase {
public:
    boolean begin() {
        SPI.begin(SD_SCK_PIN, SD_MISO_PIN, SD_MOSI_PIN, SD_CS_PIN);
        if (!SD.begin(SD_CS_PIN, SPI)) return false;
        if (!SD.exists("/csv")) SD.mkdir("/csv");
        return SD.exists("/csv") && recoverUsersFile() && recoverStudentsFile();
    }

    boolean initializeCSVFiles() {
        return initializeCSVFile(
                USERS_CSV, "id,username,password_hash,full_name,role,status,created_at\n") &&
            initializeCSVFile(
                STUDENTS_CSV, "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date\n") &&
            initializeCSVFile(
                MEASUREMENTS_CSV, "measurement_id,student_id,weight,height,bmi,bmi_classification,date,time,status,source\n") &&
            initializeCSVFile(
                RESEARCH_CSV, "evaluation_id,student_id,measurement_id,automated_weight,reference_weight,automated_height,reference_height,automated_bmi,reference_bmi,measurement_date,evaluator,absolute_error,absolute_percentage_error\n") &&
            initializeCSVFile(LOGS_CSV, "log_id,timestamp,event,details\n");
    }

    boolean writeFile(const char* filePath, const char* data) {
        File f = SD.open(filePath, FILE_WRITE);
        if (!f) return false;
        size_t written = f.print(data);
        f.close();
        return written == strlen(data);
    }

    boolean appendRecord(const char* filePath, const char* record) {
        File f = SD.open(filePath, FILE_WRITE);
        if (!f) return false;
        size_t expectedLength = strlen(record) + 2;
        boolean written = f.println(record) == expectedLength;
        f.close();
        return written;
    }

    boolean updateStudentRecord(const String& studentId, const String& replacement) {
        return modifyStudentRecords(studentId, replacement, false);
    }

    boolean removeStudentRecord(const String& studentId) {
        return modifyStudentRecords(studentId, "", true);
    }

    boolean replaceUsers(const String records[], int count) {
        if (count < 0 || count > MAX_USERS || !recoverUsersFile() || !SD.exists(USERS_CSV)) return false;

        const char* tempPath = "/csv/users.tmp";
        const char* backupPath = "/csv/users.bak";
        if (SD.exists(backupPath)) return false;
        if (SD.exists(tempPath) && !SD.remove(tempPath)) return false;

        const char* header = "id,username,password_hash,full_name,role,status,created_at";
        File temp = SD.open(tempPath, FILE_WRITE);
        if (!temp) return false;

        boolean written = temp.println(header) == strlen(header) + 2;
        for (int i = 0; written && i < count; i++) {
            if (records[i].length() > 383 ||
                records[i].indexOf('\r') >= 0 || records[i].indexOf('\n') >= 0) {
                written = false;
                break;
            }
            written = temp.println(records[i]) == records[i].length() + 2;
        }
        temp.close();
        if (!written) {
            SD.remove(tempPath);
            return false;
        }

        if (!SD.rename(USERS_CSV, backupPath)) {
            SD.remove(tempPath);
            return false;
        }
        if (!SD.rename(tempPath, USERS_CSV)) {
            SD.rename(backupPath, USERS_CSV);
            SD.remove(tempPath);
            return false;
        }
        SD.remove(backupPath);
        return true;
    }

    int readRecords(const char* filePath, char records[][384], int maxRecords) {
        File f = SD.open(filePath, FILE_READ);
        if (!f) return -1;
        int count = 0;
        while (f.available() && count < maxRecords) {
            String line = f.readStringUntil('\n');
            line.trim();
            if (line.length() > 0 &&
                !line.startsWith("id,") &&
                !line.startsWith("student_id,") &&
                !line.startsWith("measurement_id,") &&
                !line.startsWith("evaluation_id,") &&
                !line.startsWith("log_id,")) {
                if (line.length() > 383) {
                    f.close();
                    return -1;
                }
                line.toCharArray(records[count], 384);
                count++;
            }
        }
        f.close();
        return count;
    }

    boolean findStudent(const char* studentId, char record[256]) {
        File f = SD.open(STUDENTS_CSV, FILE_READ);
        if (!f) return false;
        while (f.available()) {
            String line = f.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            int idx = line.indexOf(',');
            if (idx > 0 && line.substring(0, idx) == studentId) {
                line.toCharArray(record, 256);
                f.close();
                return true;
            }
        }
        f.close();
        return false;
    }

    int getRecordCount(const char* filePath) {
        File f = SD.open(filePath, FILE_READ);
        if (!f) return -1;
        int count = 0;
        while (f.available()) {
            String line = f.readStringUntil('\n');
            line.trim();
            if (line.length() > 0 && !line.startsWith("id,") && !line.startsWith("student_id,") &&
                !line.startsWith("measurement_id,") && !line.startsWith("evaluation_id,") &&
                !line.startsWith("log_id,")) count++;
        }
        f.close();
        return count;
    }

private:
    boolean initializeCSVFile(const char* filePath, const char* header) {
        if (!SD.exists(filePath)) return writeFile(filePath, header);

        File file = SD.open(filePath, FILE_READ);
        if (!file) return false;
        const boolean isEmpty = file.size() == 0;
        file.close();
        return !isEmpty || writeFile(filePath, header);
    }

    boolean recoverUsersFile() {
        return recoverCsvFile(USERS_CSV, "/csv/users.tmp", "/csv/users.bak");
    }

    boolean recoverStudentsFile() {
        return recoverCsvFile(STUDENTS_CSV, "/csv/students.tmp", "/csv/students.bak");
    }

    boolean recoverCsvFile(const char* filePath, const char* tempPath, const char* backupPath) {
        if (SD.exists(backupPath)) {
            if (!SD.exists(filePath)) {
                if (!SD.rename(backupPath, filePath)) return false;
            } else if (!SD.remove(backupPath)) {
                return false;
            }
        }
        if (SD.exists(tempPath) && !SD.remove(tempPath)) return false;
        return true;
    }

    String firstCsvField(const String& line) {
        if (line.length() == 0 || line[0] != '"') {
            int comma = line.indexOf(',');
            return comma < 0 ? line : line.substring(0, comma);
        }

        String value;
        for (unsigned int i = 1; i < line.length(); i++) {
            if (line[i] == '"' && i + 1 < line.length() && line[i + 1] == '"') {
                value += '"';
                i++;
            } else if (line[i] == '"') {
                return value;
            } else {
                value += line[i];
            }
        }
        return "";
    }

    boolean writeLine(File& file, const String& line) {
        return file.print(line) == line.length() && file.println() == 2;
    }

    boolean commitCsvFile(const char* filePath, const char* tempPath, const char* backupPath) {
        if (!SD.rename(filePath, backupPath)) {
            SD.remove(tempPath);
            return false;
        }
        if (!SD.rename(tempPath, filePath)) {
            SD.rename(backupPath, filePath);
            SD.remove(tempPath);
            return false;
        }
        SD.remove(backupPath);
        return true;
    }

    boolean modifyStudentRecords(const String& studentId, const String& replacement, boolean remove) {
        const char* tempPath = "/csv/students.tmp";
        const char* backupPath = "/csv/students.bak";
        const char* expectedHeader =
            "student_id,qr_code_id,first_name,middle_name,last_name,grade_level,section,date_of_birth,age,sex,registration_date";
        if (studentId.length() == 0 || (!remove && replacement.length() == 0) ||
            !recoverStudentsFile() || !SD.exists(STUDENTS_CSV)) {
            return false;
        }

        File source = SD.open(STUDENTS_CSV, FILE_READ);
        if (!source) return false;
        File temp = SD.open(tempPath, FILE_WRITE);
        if (!temp) {
            source.close();
            return false;
        }

        boolean headerWritten = false;
        boolean found = false;
        boolean ok = true;
        while (source.available() && ok) {
            String line = source.readStringUntil('\n');
            line.trim();
            if (line.length() == 0) continue;
            if (!headerWritten) {
                if (line != expectedHeader) {
                    ok = false;
                    break;
                }
                headerWritten = writeLine(temp, line);
                continue;
            }

            if (firstCsvField(line) == studentId) {
                if (found) {
                    ok = false;
                    break;
                }
                found = true;
                if (!remove) ok = writeLine(temp, replacement);
            } else {
                ok = writeLine(temp, line);
            }
        }
        source.close();
        temp.close();
        if (!ok || !headerWritten || !found) {
            SD.remove(tempPath);
            return false;
        }
        return commitCsvFile(STUDENTS_CSV, tempPath, backupPath);
    }

};

#endif // CSV_DATABASE_H