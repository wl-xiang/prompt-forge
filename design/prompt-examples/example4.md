# 全局

1. 底部版权声明修改: 现在会编译出4个平台的8个可执行文件。现在需要变成16个。对于每一个平台，要有4个版本，终端启动版、托盘启动版、终端启动-省厅特供版、托盘启动-省厅特供版。非特供版中版权声明去掉最后的tooltip，特供版同样需要去掉tooltip 但是要版权文本需要改为tooltip中的内容（去掉C标和2026）

# 查看页

1. 自己发送的文件，路径不在cache ，而是在其他目录，双击无法打开，能获取到原始路径吗，双击之后直接索引到
2. linux（arm64和x86_64）和win7版本下，左侧会话栏只能正常显示自己的头像，其他会话无法正常显示头像,fix it
3. 合并转发的聊天记录当前显示为[图片不可用], 要么实现点击后弹出预览弹窗，要么不实现预览弹窗、仅显示为[合并转发内容]
4. 左侧会话栏，如果最后一条消息是图片，应该显示为[图片]，而不是编码

# 解码页

1. 设置数据路径中点击确认按钮，支持自动检测去除末尾的\Cache或/Cache，并弹出toast 提示
2. linux 双端的系统托盘，运行一段时间后，托盘图标会自己消失，而win双端的一切正常。fix it
3. linux 双端无法自动推荐数据路径，考虑root启动之后真正的home变了，考虑遍历/home 目录文件夹下所有文件，探测他们一级目录下面有没有.WXWorkLocalGovPro或者.WXWorkLocal文件夹；同理windows 下是检测C:\Users\下的所有用户名，检测底下的Documents\WXWorkLocal 或者-GovPro
4. linux 双端 默认截图路径 同样需要支持3中的遍历/home 目录文件夹下所有文件，探测他们一级目录下面有没有.WXWorkLocalGovPro/screen_shot或者.WXWorkLocal/screen_shot文件夹; windows端同样需要自动探测C:\Users\下个各个用户目录，因为用户名不一定就是固定为Administrator, 探测内部的AppData\Roaming\Tencent\{WXWorkLocal,WXWorkLocalGovPro}\screen_shot
