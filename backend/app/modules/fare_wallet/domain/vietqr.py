"""Chuỗi QR chuyển khoản VietQR (EMVCo, dịch vụ QRIBFTTA của NAPAS)."""


def crc16_ccitt(data: str) -> str:
    crc = 0xFFFF
    for byte in data.encode("ascii"):
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021 if crc & 0x8000 else crc << 1) & 0xFFFF
    return f"{crc:04X}"


def _field(tag: str, value: str) -> str:
    return f"{tag}{len(value):02d}{value}"


def build_vietqr(*, bank_bin: str, account_number: str, amount: int, content: str) -> str:
    """Mã động: có sẵn số tiền và nội dung. Mã này không tự xác nhận được tiền đã về."""
    beneficiary = _field("00", bank_bin) + _field("01", account_number)
    merchant = _field("00", "A000000727") + _field("01", beneficiary) + _field("02", "QRIBFTTA")
    body = (
        _field("00", "01")
        + _field("01", "12")
        + _field("38", merchant)
        + _field("53", "704")
        + _field("54", str(amount))
        + _field("58", "VN")
        + _field("62", _field("08", content))
        + "6304"
    )
    return body + crc16_ccitt(body)


# Mã BIN NAPAS của các ngân hàng chọn được ở Web Admin
BANKS: dict[str, str] = {
    "970436": "Vietcombank",
    "970415": "VietinBank",
    "970418": "BIDV",
    "970405": "Agribank",
    "970422": "MB Bank",
    "970407": "Techcombank",
    "970416": "ACB",
    "970432": "VPBank",
    "970423": "TPBank",
    "970403": "Sacombank",
    "970448": "OCB",
    "970452": "KienlongBank",
    "970426": "MSB",
    "970437": "HDBank",
    "970443": "SHB",
    "970441": "VIB",
}
