package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;

import java.util.HashMap;
import java.util.Map;

//客户端设置昵称事件
public class ServerEventListener_CODE_CLIENT_NICKNAME_SET implements  ServerEventListener{

    public static final int NICKNAME_MAX_LENGTH=10;

    @Override
    public void call(ClientSide client, String nickname) {
        if(nickname.trim().length()>NICKNAME_MAX_LENGTH||nickname.trim().isEmpty()){
            Map<String,Object> req=new HashMap<>();
            req.put("message","昵称无效");
            ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_CLIENT_NICKNAME_SET,req.toString());
            return;
        }
        ServerContext.CLIENT_SIDE_MAP.get(client.getId()).setNickname(nickname);
        //设置好了昵称
        ChannelUtils.pushToClient(client.getChannel(),ClientEventCode.CODE_SHOW_OPTIONS,"创建房间或加入房间");

    }
}
