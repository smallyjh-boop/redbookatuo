import logging
from logging.handlers import RotatingFileHandler

from ascript.ios.developer.api import oc

logger = logging.getLogger()
logger.setLevel(logging.DEBUG)
logger_switch = False


def init_logging(log_file=None):
    global logger_switch,logger
    logger_switch = oc.get_log_switch()
    if not logger_switch:
        return

    for handler in logger.handlers:
        logger.removeHandler(handler)

    handler = RotatingFileHandler(log_file, maxBytes=1024 * 1024, backupCount=10)  # 例如，设置最大1MB，保留5个备份
    handler.setLevel(logging.DEBUG)
    formatter = logging.Formatter('%(asctime)s - %(levelname)s - %(message)s')
    handler.setFormatter(formatter)
    # handler.mode = 'a'
    # if handler in logger.handlers:
    #     logger.removeHandler(handler)
    logger.addHandler(handler)


def recode_loger(msg, t):
    global logger_switch,logger
    if logger and logger_switch and logger.hasHandlers():
        if t == 'i':
            logger.info(msg.rstrip())
        else:
            logger.error(msg.rstrip())