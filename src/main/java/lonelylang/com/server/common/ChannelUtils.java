package lonelylang.com.server.common;

import io.netty.channel.Channel;
import io.netty.channel.ChannelFuture;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import lonelylang.com.poker.entity.Msg;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.poker.enums.ServerEventCode;

public class ChannelUtils {

    public static void pushToClient(Channel channel, ClientEventCode code, String data) {
        pushToClient(channel, code, data, null);
    }

    public static void pushToClient(Channel channel, ClientEventCode code, String data, String info) {
        if (channel != null) {
            if (channel.pipeline().get("ws") != null) {
                Msg msg = new Msg();
                msg.setCode(code.toString());
                msg.setData(data);
                msg.setInfo(info);
                channel.writeAndFlush(new TextWebSocketFrame(JsonUtils.toJson(msg)));
            }
        }
    }

    public static ChannelFuture pushToServer(Channel channel, ServerEventCode code, String data) {
        if (channel.pipeline().get("ws") != null) {
            Msg msg = new Msg();
            msg.setCode(code.toString());
            msg.setData(data);
            return channel.writeAndFlush(new TextWebSocketFrame(JsonUtils.toJson(msg)));
        }
        return null;
    }

}
