"""Operator-only account management. Passwords are never command arguments."""
import argparse
from getpass import getpass

import pyotp
from dotenv import load_dotenv

from .app.modules.auth import store


def password():
    first = getpass("Mật khẩu mới (12–128 ký tự): ")
    if first != getpass("Nhập lại mật khẩu: "):
        raise ValueError("Mật khẩu không khớp")
    return first


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", help="Cấu hình cùng môi trường với API")
    commands = parser.add_subparsers(dest="action",required=True)
    commands.add_parser("init")
    for action in ("create","reset","disable","enable","role","enable-otp","disable-otp"):
        command = commands.add_parser(action)
        command.add_argument("login")
        if action in ("create","role"):
            command.add_argument("--role",choices=["viewer","admin"],required=True)
    args = parser.parse_args()
    if args.env_file and not load_dotenv(args.env_file):
        raise SystemExit("Không đọc được cấu hình.")
    action = args.action
    if action == "init":
        store.initialize()
    elif action == "create":
        store.create(args.login,password(),args.role)
    elif action == "reset":
        store.update(args.login,"reset",store.hash_password(password()))
    elif action == "enable-otp":
        box = store.otp_box()
        secret = pyotp.random_base32()
        print("Nhập khóa này vào ứng dụng xác thực TOTP (6 số, 30 giây), không chia sẻ:",secret)
        if not pyotp.TOTP(secret).verify(getpass("Xác nhận mã 6 số: ")):
            raise ValueError("Sai mã. Chưa thay đổi tài khoản.")
        store.update(args.login,"otp",box.encrypt(secret.encode()).decode())
    elif action == "disable-otp":
        store.update(args.login,"otp")
    else:
        store.update(args.login,action,getattr(args,"role",None))
    print("Đã hoàn tất:",action)


if __name__ == "__main__":
    try:
        main()
    except (ValueError,RuntimeError) as exc:
        raise SystemExit(str(exc)) from None
